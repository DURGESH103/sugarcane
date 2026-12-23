from rest_framework import serializers
from rest_framework.validators import UniqueValidator

from .constants import LOGIN_PORTALS, OverrideEffect, Portal
from .models import Permission, Role, User, UserPermissionOverride
from .validators import MOBILE_RE, normalize_mobile, username_validator


class MobileField(serializers.CharField):
    def to_internal_value(self, data):
        value = normalize_mobile(super().to_internal_value(data))
        if value and not MOBILE_RE.match(value):
            raise serializers.ValidationError("Enter a valid 10-digit Indian mobile number.")
        return value


# ------------------------------------------------------------------ shared
class RoleSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ["code", "name", "portal"]


class MeSerializer(serializers.ModelSerializer):
    role = RoleSummarySerializer(read_only=True)
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "full_name",
            "email",
            "mobile",
            "role",
            "permissions",
            "is_mobile_verified",
            "must_change_password",
            "last_login",
            "password_changed_at",
            "photo_updated_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_permissions(self, obj) -> list[str]:
        return sorted(obj.get_permission_codes())


class AuthTokenResponseSerializer(serializers.Serializer):
    access = serializers.CharField()
    access_expires_at = serializers.DateTimeField()
    user = MeSerializer()


class DetailResponseSerializer(serializers.Serializer):
    detail = serializers.CharField()


class OTPIssuedResponseSerializer(DetailResponseSerializer):
    expires_in = serializers.IntegerField()
    resend_after = serializers.IntegerField()


# ------------------------------------------------------------------ auth inputs
class LoginSerializer(serializers.Serializer):
    portal = serializers.ChoiceField(choices=sorted(LOGIN_PORTALS))
    identifier = serializers.CharField(max_length=254, trim_whitespace=True)
    password = serializers.CharField(max_length=128, trim_whitespace=False)


class OTPRequestSerializer(serializers.Serializer):
    mobile = MobileField(max_length=20)


class OTPLoginSerializer(serializers.Serializer):
    mobile = MobileField(max_length=20)
    code = serializers.RegexField(r"^\d{6}$", error_messages={"invalid": "Enter the 6-digit code."})


class ForgotPasswordSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254, help_text="Username, email or mobile number")


class ResetPasswordSerializer(serializers.Serializer):
    identifier = serializers.CharField(max_length=254)
    code = serializers.RegexField(r"^\d{6}$", error_messages={"invalid": "Enter the 6-digit code."})
    new_password = serializers.CharField(max_length=128, trim_whitespace=False)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(max_length=128, trim_whitespace=False)
    new_password = serializers.CharField(max_length=128, trim_whitespace=False)


class PhotoUploadSerializer(serializers.Serializer):
    photo = serializers.FileField(help_text="JPEG or PNG, up to 5 MB. Cropped to a square.")


class ProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, min_length=2, required=False)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)

    def validate_email(self, value):
        if value and User.objects.filter(email__iexact=value).exclude(pk=self.context["request"].user.pk).exists():
            raise serializers.ValidationError("This email address is already in use.")
        return value


# ------------------------------------------------------------- administration
class PermissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Permission
        fields = ["code", "module", "name", "description"]


class RoleSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()
    user_count = serializers.IntegerField(read_only=True)
    editable = serializers.SerializerMethodField()

    class Meta:
        model = Role
        fields = ["id", "code", "name", "description", "portal", "is_system", "permissions", "user_count", "editable"]

    def get_permissions(self, obj) -> list[str]:
        if obj.is_super_admin:
            return sorted(Permission.objects.values_list("code", flat=True))
        return sorted(rp.permission.code for rp in obj.role_permissions.all())

    def get_editable(self, obj) -> bool:
        return not obj.is_super_admin and obj.portal != Portal.FARMER


class RolePermissionsUpdateSerializer(serializers.Serializer):
    permissions = serializers.ListField(child=serializers.CharField(max_length=64), allow_empty=True)


class UserListSerializer(serializers.ModelSerializer):
    role = RoleSummarySerializer(read_only=True)
    is_locked = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "full_name",
            "email",
            "mobile",
            "role",
            "is_active",
            "is_locked",
            "must_change_password",
            "last_login",
            "photo_updated_at",
            "created_at",
        ]


class UserDetailSerializer(UserListSerializer):
    permissions = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()

    class Meta(UserListSerializer.Meta):
        fields = UserListSerializer.Meta.fields + [
            "is_mobile_verified",
            "permissions",
            "password_changed_at",
            "deactivated_at",
            "created_by",
            "updated_at",
        ]

    def get_permissions(self, obj) -> list[str]:
        return sorted(obj.get_permission_codes())

    def get_created_by(self, obj) -> str | None:
        return obj.created_by.full_name if obj.created_by else None


class _RoleCodeField(serializers.SlugRelatedField):
    def __init__(self, **kwargs):
        super().__init__(slug_field="code", queryset=Role.objects.all(), **kwargs)


class UserCreateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, min_length=2)
    role = _RoleCodeField()
    username = serializers.CharField(
        max_length=50,
        required=False,
        allow_blank=True,
        validators=[
            username_validator,
            UniqueValidator(User.objects.all(), lookup="iexact", message="This username is already taken."),
        ],
    )
    email = serializers.EmailField(
        required=False,
        allow_blank=True,
        allow_null=True,
        validators=[
            UniqueValidator(User.objects.all(), lookup="iexact", message="This email address is already in use.")
        ],
    )
    mobile = MobileField(
        max_length=20,
        required=False,
        allow_blank=True,
        allow_null=True,
        validators=[UniqueValidator(User.objects.all(), message="This mobile number is already registered.")],
    )
    password = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)
    must_change_password = serializers.BooleanField(default=True)

    def validate(self, attrs):
        role = attrs["role"]
        if role.portal == Portal.FARMER:
            if not attrs.get("mobile"):
                raise serializers.ValidationError({"mobile": ["A mobile number is required for farmer accounts."]})
            if User.objects.filter(username=attrs["mobile"]).exists():
                raise serializers.ValidationError({"mobile": ["This mobile number is already registered."]})
            attrs["username"] = None
        else:
            if not attrs.get("username"):
                raise serializers.ValidationError({"username": ["A username is required for staff accounts."]})
            if not attrs.get("email") and not attrs.get("mobile"):
                raise serializers.ValidationError(
                    {"email": ["Provide an email or mobile number so the user can reset their password."]}
                )
        return attrs


class UserUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150, min_length=2, required=False)
    role = _RoleCodeField(required=False)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    mobile = MobileField(max_length=20, required=False, allow_blank=True, allow_null=True)

    def validate_email(self, value):
        if value and User.objects.filter(email__iexact=value).exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError("This email address is already in use.")
        return value

    def validate_mobile(self, value):
        if value and User.objects.filter(mobile=value).exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError("This mobile number is already registered.")
        return value

    def validate(self, attrs):
        user = self.instance
        role = attrs.get("role", user.role)
        mobile = attrs.get("mobile", user.mobile)
        email = attrs.get("email", user.email)
        if role.portal == Portal.FARMER and not mobile:
            raise serializers.ValidationError({"mobile": ["A mobile number is required for farmer accounts."]})
        if role.portal != Portal.FARMER and not mobile and not email:
            raise serializers.ValidationError({"email": ["Provide an email or mobile number."]})
        return attrs


class AdminSetPasswordSerializer(serializers.Serializer):
    password = serializers.CharField(max_length=128, trim_whitespace=False)
    require_change = serializers.BooleanField(default=True)


class PermissionOverrideSerializer(serializers.ModelSerializer):
    permission = serializers.SlugRelatedField(slug_field="code", read_only=True)
    granted_by = serializers.CharField(source="granted_by.full_name", read_only=True, default=None)

    class Meta:
        model = UserPermissionOverride
        fields = ["permission", "effect", "reason", "granted_by", "created_at"]


class PermissionOverrideInputSerializer(serializers.Serializer):
    permission = serializers.CharField(max_length=64)
    effect = serializers.ChoiceField(choices=OverrideEffect.choices)
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class PermissionOverridesUpdateSerializer(serializers.Serializer):
    overrides = PermissionOverrideInputSerializer(many=True)
