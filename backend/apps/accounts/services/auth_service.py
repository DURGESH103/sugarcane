"""Password and OTP sign-in, lockout and session revocation."""

import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.notifications.models import NotificationCategory
from apps.notifications.services import notify

from ..constants import LOGIN_PORTALS, OTPPurpose, Portal
from ..models import User
from ..tokens import IssuedTokens, issue_tokens
from ..validators import MOBILE_RE, normalize_mobile
from . import otp_service
from .lookup import find_user_by_identifier

logger = logging.getLogger("sugarcane.auth")

INVALID_CREDENTIALS = "The username or password you entered is incorrect."
_DUMMY_HASH = None


def _dummy_hash() -> str:
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = make_password("timing-equaliser-not-a-real-password")
    return _DUMMY_HASH


def _invalid(message=INVALID_CREDENTIALS):
    return ServiceError(message, code="invalid_credentials", status_code=400)


def _locked_error(user: User) -> ServiceError:
    minutes = max(1, int((user.locked_until - timezone.now()).total_seconds() // 60) + 1)
    return ServiceError(
        f"Too many failed attempts. Your account is locked for about {minutes} minute(s).",
        code="account_locked",
        status_code=423,
    )


def _lookup_for_portal(portal: str, identifier: str) -> User | None:
    if portal == "farmer":
        mobile = normalize_mobile(identifier)
        if not MOBILE_RE.match(mobile):
            return None
        return User.objects.select_related("role").filter(mobile=mobile).first()
    return find_user_by_identifier(identifier)


def _register_failure(user: User) -> None:
    policy = settings.AUTH_POLICY
    with transaction.atomic():
        User.objects.filter(pk=user.pk).update(failed_login_attempts=F("failed_login_attempts") + 1)
        user.refresh_from_db(fields=["failed_login_attempts", "locked_until"])
        if user.failed_login_attempts >= policy["MAX_FAILED_LOGINS"]:
            user.locked_until = timezone.now() + timedelta(minutes=policy["LOCKOUT_MINUTES"])
            user.failed_login_attempts = 0
            user.save(update_fields=["locked_until", "failed_login_attempts"])
            audit.record(AuditAction.ACCOUNT_LOCKED, actor=user, entity=user)
            notify(
                user,
                "Account temporarily locked",
                "Your account was locked after several failed sign-in attempts. If this was not you, "
                "contact the factory administrator.",
                category=NotificationCategory.SECURITY,
            )
            logger.warning("Account locked after repeated failures user_id=%s", user.pk)


def login_with_password(portal: str, identifier: str, password: str) -> User:
    """Validate credentials for a login portal. Raises ServiceError on failure."""
    if portal not in LOGIN_PORTALS:
        raise ServiceError("Unknown sign-in portal.", code="invalid_portal")
    user = _lookup_for_portal(portal, identifier)
    if user is None:
        check_password(password, _dummy_hash())  # equalise response time
        audit.record(
            AuditAction.LOGIN_FAILED,
            changes={"identifier": identifier[:100], "portal": portal, "reason": "unknown_user"},
        )
        raise _invalid()
    if user.is_locked:
        audit.record(AuditAction.LOGIN_FAILED, actor=user, entity=user, changes={"portal": portal, "reason": "locked"})
        raise _locked_error(user)
    if not user.check_password(password):
        audit.record(
            AuditAction.LOGIN_FAILED, actor=user, entity=user, changes={"portal": portal, "reason": "bad_password"}
        )
        _register_failure(user)
        if user.is_locked:
            raise _locked_error(user)
        raise _invalid()
    if not user.is_active or user.role.portal not in LOGIN_PORTALS[portal]:
        reason = "inactive" if not user.is_active else "wrong_portal"
        audit.record(AuditAction.LOGIN_FAILED, actor=user, entity=user, changes={"portal": portal, "reason": reason})
        raise _invalid()
    return user


def complete_login(user: User, *, method: str) -> IssuedTokens:
    """Record a successful sign-in and issue tokens."""
    now = timezone.now()
    User.objects.filter(pk=user.pk).update(last_login=now, failed_login_attempts=0, locked_until=None)
    user.last_login, user.failed_login_attempts, user.locked_until = now, 0, None
    audit.record(AuditAction.LOGIN, actor=user, entity=user, changes={"method": method, "portal": user.role.portal})
    return issue_tokens(user)


# ----------------------------------------------------------------- farmer OTP login
def request_login_otp(mobile: str) -> dict:
    """Send a sign-in code to a registered, active farmer. Response never reveals whether the number exists."""
    mobile = normalize_mobile(mobile)
    if not MOBILE_RE.match(mobile):
        raise ServiceError(
            "Enter a valid 10-digit mobile number.",
            code="validation_error",
            fields={"mobile": ["Enter a valid 10-digit mobile number."]},
        )
    otp_service.enforce_request_limits(f"login:{mobile}")
    user = User.objects.select_related("role").filter(mobile=mobile).first()
    if user and user.is_active and user.role.portal == Portal.FARMER and not user.is_locked:
        otp_service.issue(user, OTPPurpose.LOGIN)
    return otp_service.public_issue_response()


def login_with_otp(mobile: str, code: str) -> User:
    mobile = normalize_mobile(mobile)
    user = User.objects.select_related("role").filter(mobile=mobile).first() if MOBILE_RE.match(mobile) else None
    if user is None or not user.is_active or user.role.portal != Portal.FARMER:
        raise otp_service.invalid_code_error()
    if user.is_locked:
        raise _locked_error(user)
    otp_service.verify(user, OTPPurpose.LOGIN, code)
    if not user.is_mobile_verified:
        User.objects.filter(pk=user.pk).update(is_mobile_verified=True)
        user.is_mobile_verified = True
    return user
