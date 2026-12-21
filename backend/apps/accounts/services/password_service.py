"""Password change, OTP-based reset and administrator-set passwords."""

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.notifications.models import NotificationCategory
from apps.notifications.services import notify

from ..constants import OTPPurpose
from ..models import User
from ..tokens import revoke_all_refresh_tokens
from . import otp_service
from .lookup import find_user_by_identifier


def _validate_new_password(password: str, user: User, field: str = "new_password") -> None:
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise ServiceError(exc.messages[0], code="validation_error", fields={field: list(exc.messages)}) from exc


def _apply_new_password(user: User, password: str, *, must_change: bool) -> None:
    """Set the password, revoke every existing session and clear lockout state."""
    user.set_password(password)
    user.must_change_password = must_change
    user.password_changed_at = timezone.now()
    user.failed_login_attempts = 0
    user.locked_until = None
    user.save(
        update_fields=[
            "password",
            "must_change_password",
            "password_changed_at",
            "failed_login_attempts",
            "locked_until",
        ]
    )
    User.objects.filter(pk=user.pk).update(token_version=F("token_version") + 1)
    user.refresh_from_db(fields=["token_version"])
    revoke_all_refresh_tokens(user)


@transaction.atomic
def change_password(user: User, current_password: str, new_password: str) -> User:
    if not user.check_password(current_password):
        raise ServiceError(
            "Your current password is incorrect.",
            code="validation_error",
            fields={"current_password": ["Your current password is incorrect."]},
        )
    if current_password == new_password:
        raise ServiceError(
            "Choose a password different from your current one.",
            code="validation_error",
            fields={"new_password": ["Choose a password different from your current one."]},
        )
    _validate_new_password(new_password, user)
    _apply_new_password(user, new_password, must_change=False)
    audit.record(AuditAction.PASSWORD_CHANGED, actor=user, entity=user)
    notify(
        user,
        "Password changed",
        "Your password was changed. Other signed-in devices were signed out.",
        category=NotificationCategory.SECURITY,
    )
    return user


def request_reset(identifier: str) -> dict:
    """Send a reset code if the identifier matches an active account. Never reveals existence."""
    key = (identifier or "").strip().lower()
    otp_service.enforce_request_limits(f"reset:{key}")
    user = find_user_by_identifier(identifier)
    if user is not None and user.is_active:
        otp_service.issue(user, OTPPurpose.PASSWORD_RESET)
    return otp_service.public_issue_response()


def reset_with_otp(identifier: str, code: str, new_password: str) -> User:
    user = find_user_by_identifier(identifier)
    if user is None or not user.is_active:
        raise otp_service.invalid_code_error()
    # Validate the new password first so a weak password does not consume the code.
    _validate_new_password(new_password, user)
    otp_service.verify(user, OTPPurpose.PASSWORD_RESET, code)
    with transaction.atomic():
        _apply_new_password(user, new_password, must_change=False)
        audit.record(AuditAction.PASSWORD_RESET, actor=user, entity=user, changes={"method": "otp"})
        notify(
            user,
            "Password reset",
            "Your password was reset using a verification code. All devices were signed out.",
            category=NotificationCategory.SECURITY,
        )
    return user


@transaction.atomic
def set_password_by_admin(actor: User, user: User, new_password: str, *, require_change: bool = True) -> User:
    if user.is_super_admin and not actor.is_super_admin:
        raise ServiceError(
            "Only a Super Admin can manage Super Admin accounts.", code="permission_denied", status_code=403
        )
    if user.pk == actor.pk:
        raise ServiceError("Use 'Change password' to change your own password.", code="self_password_reset")
    _validate_new_password(new_password, user, field="password")
    _apply_new_password(user, new_password, must_change=require_change)
    audit.record(
        AuditAction.USER_PASSWORD_SET_BY_ADMIN, actor=actor, entity=user, changes={"require_change": require_change}
    )
    notify(
        user,
        "Password reset by administrator",
        "An administrator set a new password for your account.",
        category=NotificationCategory.SECURITY,
    )
    return user
