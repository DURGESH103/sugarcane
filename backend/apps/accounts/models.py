import uuid

from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser
from django.core.files.storage import FileSystemStorage
from django.db import models
from django.utils import timezone

from apps.core.models import TimeStampedModel

from .constants import OTPChannel, OTPPurpose, OTPStatus, OverrideEffect, Portal, RoleCode
from .managers import UserManager
from .validators import mobile_validator


class Role(TimeStampedModel):
    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=255, blank=True)
    portal = models.CharField(max_length=10, choices=Portal.choices)
    is_system = models.BooleanField(default=True, help_text="System roles cannot be deleted.")
    sort_order = models.PositiveSmallIntegerField(default=100)
    permissions = models.ManyToManyField("Permission", through="RolePermission", related_name="roles")

    class Meta:
        db_table = "roles"
        ordering = ["sort_order", "name"]

    def __str__(self) -> str:
        return self.name

    @property
    def is_super_admin(self) -> bool:
        return self.code == RoleCode.SUPER_ADMIN


class Permission(models.Model):
    code = models.CharField(max_length=64, unique=True)
    module = models.CharField(max_length=32, db_index=True)
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=255, blank=True)

    class Meta:
        db_table = "permissions"
        ordering = ["module", "code"]

    def __str__(self) -> str:
        return self.code


class RolePermission(models.Model):
    role = models.ForeignKey(Role, on_delete=models.CASCADE, related_name="role_permissions")
    permission = models.ForeignKey(Permission, on_delete=models.CASCADE, related_name="+")
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "role_permissions"
        constraints = [models.UniqueConstraint(fields=["role", "permission"], name="uq_role_permission")]

    def __str__(self) -> str:
        return f"{self.role_id}:{self.permission_id}"


def photo_storage():
    """Profile photos are personal data: kept outside the public media folder (resolved per call for tests)."""
    return FileSystemStorage(location=settings.PRIVATE_MEDIA_ROOT, base_url=None)


def photo_path(instance: "User", filename: str) -> str:
    return f"users/photos/{uuid.uuid4().hex}.jpg"


class User(AbstractBaseUser, TimeStampedModel):
    """A person who signs in: factory staff or a farmer.

    Staff sign in with username (or email). Farmers sign in with their mobile
    number, which is also stored as their username.
    """

    username = models.CharField(max_length=150, unique=True)
    full_name = models.CharField(max_length=150)
    email = models.EmailField(max_length=254, unique=True, null=True, blank=True)
    mobile = models.CharField(max_length=10, unique=True, null=True, blank=True, validators=[mobile_validator])
    role = models.ForeignKey(Role, on_delete=models.PROTECT, related_name="users")
    is_active = models.BooleanField(default=True)
    is_mobile_verified = models.BooleanField(default=False)
    must_change_password = models.BooleanField(default=False)
    failed_login_attempts = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    password_changed_at = models.DateTimeField(null=True, blank=True)
    token_version = models.PositiveIntegerField(
        default=1, help_text="Incremented to revoke every issued token (password change, deactivation)."
    )
    created_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    deactivated_at = models.DateTimeField(null=True, blank=True)
    photo = models.FileField(upload_to=photo_path, storage=photo_storage, max_length=255, blank=True)
    photo_updated_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = "username"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        db_table = "users"
        ordering = ["full_name"]
        indexes = [models.Index(fields=["role", "is_active"], name="ix_users_role_active")]

    def __str__(self) -> str:
        return f"{self.full_name} ({self.username})"

    # ------------------------------------------------------------ access control
    @property
    def portal(self) -> str:
        return self.role.portal

    @property
    def is_super_admin(self) -> bool:
        return self.role.code == RoleCode.SUPER_ADMIN

    @property
    def is_farmer(self) -> bool:
        return self.role.portal == Portal.FARMER

    @property
    def is_staff_member(self) -> bool:
        return self.is_active and self.role.portal != Portal.FARMER

    def get_permission_codes(self) -> frozenset[str]:
        """Effective permissions: role grants, plus ALLOW overrides, minus DENY overrides."""
        cached = getattr(self, "_permission_cache", None)
        if cached is not None:
            return cached
        if self.is_super_admin:
            codes = frozenset(Permission.objects.values_list("code", flat=True))
        else:
            codes = set(RolePermission.objects.filter(role_id=self.role_id).values_list("permission__code", flat=True))
            for code, effect in self.permission_overrides.values_list("permission__code", "effect"):
                if effect == OverrideEffect.ALLOW:
                    codes.add(code)
                else:
                    codes.discard(code)
            codes = frozenset(codes)
        self._permission_cache = codes
        return codes

    def has_app_permission(self, code: str) -> bool:
        if not self.is_active:
            return False
        if self.is_super_admin:
            return True
        return code in self.get_permission_codes()

    def clear_permission_cache(self) -> None:
        self.__dict__.pop("_permission_cache", None)

    @property
    def is_locked(self) -> bool:
        return bool(self.locked_until and self.locked_until > timezone.now())


class UserPermissionOverride(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="permission_overrides")
    permission = models.ForeignKey(Permission, on_delete=models.CASCADE, related_name="+")
    effect = models.CharField(max_length=5, choices=OverrideEffect.choices)
    reason = models.CharField(max_length=255, blank=True)
    granted_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "user_permissions"
        constraints = [models.UniqueConstraint(fields=["user", "permission"], name="uq_user_permission")]

    def __str__(self) -> str:
        return f"{self.effect} {self.permission_id} for user {self.user_id}"


class OTPRequest(models.Model):
    # Empty for codes sent to a number that has no account yet (farmer self-registration).
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.CASCADE, related_name="otp_requests")
    purpose = models.CharField(max_length=20, choices=OTPPurpose.choices)
    channel = models.CharField(max_length=10, choices=OTPChannel.choices)
    destination = models.CharField(max_length=254)
    salt = models.CharField(max_length=32)
    code_hash = models.CharField(max_length=64)
    status = models.CharField(max_length=12, choices=OTPStatus.choices, default=OTPStatus.ACTIVE)
    attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=3)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    request_ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "otp_requests"
        indexes = [
            models.Index(fields=["user", "purpose", "status"], name="ix_otp_user_purpose_status"),
            models.Index(fields=["destination", "purpose", "status"], name="ix_otp_dest_purpose_status"),
        ]
        ordering = ["-created_at"]

    def __str__(self) -> str:
        target = f"user {self.user_id}" if self.user_id else "an unregistered number"
        return f"{self.purpose} code for {target} ({self.status})"

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at
