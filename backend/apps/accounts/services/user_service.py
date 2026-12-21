"""User administration rules (create, update, activate/deactivate, permission overrides)."""

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.notifications.models import NotificationCategory
from apps.notifications.services import notify

from ..constants import Portal, RoleCode
from ..models import Permission, Role, User, UserPermissionOverride
from ..tokens import revoke_all_refresh_tokens
from .password_service import _validate_new_password

TRACKED_FIELDS = ("full_name", "email", "mobile", "role")


def _forbid(message: str):
    return ServiceError(message, code="permission_denied", status_code=403)


def _ensure_can_manage(actor: User, target_role: Role, target: User | None = None) -> None:
    """Only a Super Admin may create or modify Super Admin accounts."""
    touches_super = target_role.code == RoleCode.SUPER_ADMIN or (target is not None and target.is_super_admin)
    if touches_super and not actor.is_super_admin:
        raise _forbid("Only a Super Admin can manage Super Admin accounts.")


def _active_super_admins_excluding(user: User) -> int:
    return User.objects.filter(role__code=RoleCode.SUPER_ADMIN, is_active=True).exclude(pk=user.pk).count()


def _revoke_sessions(user: User) -> None:
    User.objects.filter(pk=user.pk).update(token_version=F("token_version") + 1)
    user.refresh_from_db(fields=["token_version"])
    revoke_all_refresh_tokens(user)


@transaction.atomic
def create_user(
    actor: User,
    *,
    role: Role,
    full_name: str,
    password: str,
    username: str | None = None,
    email: str | None = None,
    mobile: str | None = None,
    must_change_password: bool = True,
) -> User:
    _ensure_can_manage(actor, role)
    if role.portal == Portal.FARMER:
        username = mobile  # farmers sign in with their mobile number
    user = User(
        username=username,
        full_name=full_name.strip(),
        email=(email or None) and email.lower(),
        mobile=mobile or None,
        role=role,
        must_change_password=must_change_password,
        created_by=actor,
    )
    _validate_new_password(password, user, field="password")
    user.set_password(password)
    user.password_changed_at = timezone.now()
    user.save()
    audit.record(
        AuditAction.USER_CREATED,
        actor=actor,
        entity=user,
        changes={"username": user.username, "role": role.code, "email": user.email, "mobile": user.mobile},
    )
    notify(
        user,
        "Welcome to SugarCane Connect",
        f"Your {role.name} account has been created.",
        category=NotificationCategory.ACCOUNT,
        link="/profile",
    )
    return user


@transaction.atomic
def update_user(actor: User, user: User, **data) -> User:
    new_role: Role | None = data.get("role")
    _ensure_can_manage(actor, new_role or user.role, user)
    if new_role and new_role.pk != user.role_id:
        if (new_role.portal == Portal.FARMER) != (user.role.portal == Portal.FARMER):
            raise ServiceError(
                "An account cannot be moved between the farmer and staff portals.", code="invalid_role_change"
            )
        if user.is_super_admin and _active_super_admins_excluding(user) == 0:
            raise ServiceError("The last active Super Admin cannot be assigned another role.", code="last_super_admin")
        if user.pk == actor.pk:
            raise ServiceError("You cannot change your own role.", code="self_role_change")

    before = {f: (getattr(user, f).code if f == "role" else getattr(user, f)) for f in TRACKED_FIELDS}
    if "full_name" in data:
        user.full_name = data["full_name"].strip()
    if "email" in data:
        user.email = (data["email"] or None) and data["email"].lower()
    if "mobile" in data:
        new_mobile = data["mobile"] or None
        if new_mobile != user.mobile:
            user.is_mobile_verified = False
        user.mobile = new_mobile
        if user.role.portal == Portal.FARMER and new_mobile:
            user.username = new_mobile
    role_changed = bool(new_role and new_role.pk != user.role_id)
    if new_role:
        user.role = new_role
    user.save()
    after = {f: (getattr(user, f).code if f == "role" else getattr(user, f)) for f in TRACKED_FIELDS}
    diff = {f: {"from": before[f], "to": after[f]} for f in TRACKED_FIELDS if before[f] != after[f]}
    if diff:
        audit.record(AuditAction.USER_UPDATED, actor=actor, entity=user, changes=diff)
    if role_changed:
        _revoke_sessions(user)
        notify(
            user,
            "Your role was changed",
            f"Your role is now {new_role.name}. Please sign in again.",
            category=NotificationCategory.ACCOUNT,
        )
    return user


@transaction.atomic
def set_active(actor: User, user: User, active: bool) -> User:
    _ensure_can_manage(actor, user.role, user)
    if user.is_active == active:
        return user
    if not active:
        if user.pk == actor.pk:
            raise ServiceError("You cannot deactivate your own account.", code="self_deactivation")
        if user.is_super_admin and _active_super_admins_excluding(user) == 0:
            raise ServiceError("The last active Super Admin cannot be deactivated.", code="last_super_admin")
    user.is_active = active
    user.deactivated_at = None if active else timezone.now()
    if active:
        user.failed_login_attempts = 0
        user.locked_until = None
    user.save(update_fields=["is_active", "deactivated_at", "failed_login_attempts", "locked_until", "updated_at"])
    if not active:
        _revoke_sessions(user)
    audit.record(AuditAction.USER_ACTIVATED if active else AuditAction.USER_DEACTIVATED, actor=actor, entity=user)
    return user


@transaction.atomic
def set_permission_overrides(actor: User, user: User, overrides: list[dict]) -> list[UserPermissionOverride]:
    """Replace the user's overrides. ``overrides`` = [{"permission": code, "effect": ALLOW|DENY, "reason": str}]."""
    _ensure_can_manage(actor, user.role, user)
    if user.is_super_admin:
        raise ServiceError("Super Admin accounts always have every permission.", code="super_admin_overrides")
    if user.pk == actor.pk:
        raise ServiceError("You cannot change your own permissions.", code="self_permission_change")
    codes = [o["permission"] for o in overrides]
    if len(codes) != len(set(codes)):
        raise ServiceError("Each permission may appear only once.", code="validation_error")
    perms = {p.code: p for p in Permission.objects.filter(code__in=codes)}
    unknown = sorted(set(codes) - set(perms))
    if unknown:
        raise ServiceError(f"Unknown permission(s): {', '.join(unknown)}", code="validation_error")

    before = {o.permission.code: o.effect for o in user.permission_overrides.select_related("permission")}
    user.permission_overrides.all().delete()
    created = [
        UserPermissionOverride.objects.create(
            user=user,
            permission=perms[o["permission"]],
            effect=o["effect"],
            reason=o.get("reason", "")[:255],
            granted_by=actor,
        )
        for o in overrides
    ]
    after = {o["permission"]: o["effect"] for o in overrides}
    if before != after:
        audit.record(
            AuditAction.USER_PERMISSIONS_UPDATED, actor=actor, entity=user, changes={"from": before, "to": after}
        )
    user.clear_permission_cache()
    return created


@transaction.atomic
def update_profile(user: User, **data) -> User:
    """Self-service profile changes (name and email only; mobile changes need verification)."""
    before = {"full_name": user.full_name, "email": user.email}
    if "full_name" in data:
        user.full_name = data["full_name"].strip()
    if "email" in data:
        user.email = (data["email"] or None) and data["email"].lower()
    user.save(update_fields=["full_name", "email", "updated_at"])
    after = {"full_name": user.full_name, "email": user.email}
    diff = {k: {"from": before[k], "to": after[k]} for k in before if before[k] != after[k]}
    if diff:
        audit.record(AuditAction.PROFILE_UPDATED, actor=user, entity=user, changes=diff)
    return user


__all__ = [
    "create_user",
    "update_user",
    "set_active",
    "set_permission_overrides",
    "update_profile",
]
