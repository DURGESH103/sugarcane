"""One-time verification codes: generation, delivery, verification and abuse limits."""

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core import ratelimit
from apps.core.context import get_context
from apps.core.exceptions import ServiceError
from apps.notifications.sms import send_sms

from ..constants import OTPChannel, OTPPurpose, OTPStatus
from ..models import OTPRequest, User
from .lookup import mask_email, mask_mobile

logger = logging.getLogger("sugarcane.otp")

_PURPOSE_TEXT = {
    OTPPurpose.LOGIN: "sign-in",
    OTPPurpose.PASSWORD_RESET: "password reset",
    OTPPurpose.REGISTRATION: "registration",
}


def _cfg():
    return settings.OTP


def _hash(salt: str, code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"{salt}:{code}".encode(), hashlib.sha256).hexdigest()


def generate_code() -> str:
    length = _cfg()["LENGTH"]
    return f"{secrets.randbelow(10**length):0{length}d}"


def public_issue_response() -> dict:
    cfg = _cfg()
    return {
        "detail": "If the details match a registered account, a verification code has been sent.",
        "expires_in": cfg["TTL_SECONDS"],
        "resend_after": cfg["RESEND_COOLDOWN_SECONDS"],
    }


def invalid_code_error() -> ServiceError:
    return ServiceError(
        "The verification code is incorrect or has expired.",
        code="invalid_otp",
        fields={"code": ["The verification code is incorrect or has expired."]},
    )


def enforce_request_limits(key: str) -> None:
    """Per-identifier cooldown and hourly cap. Applied whether or not the account exists."""
    cfg = _cfg()
    remaining = ratelimit.is_cooling_down(f"otp:{key}")
    if remaining:
        raise ServiceError(
            f"Please wait {remaining} seconds before requesting another code.",
            code="otp_cooldown",
            status_code=429,
            fields={"retry_after": [str(remaining)]},
        )
    allowed, _ = ratelimit.hit(f"otp-hour:{key}", cfg["MAX_PER_HOUR"], 3600)
    if not allowed:
        raise ServiceError(
            "Too many verification codes requested. Please try again after an hour.",
            code="otp_limit",
            status_code=429,
        )
    ratelimit.start_cooldown(f"otp:{key}", cfg["RESEND_COOLDOWN_SECONDS"])


def _channel_for(user: User) -> tuple[str, str] | None:
    if user.mobile:
        return OTPChannel.SMS, user.mobile
    if user.email:
        return OTPChannel.EMAIL, user.email
    return None


def _create_and_deliver(user: User | None, purpose: str, channel_type: str, destination: str) -> OTPRequest:
    cfg = _cfg()
    code = generate_code()
    salt = secrets.token_hex(16)
    with transaction.atomic():
        if user is not None:
            OTPRequest.objects.filter(user=user, purpose=purpose, status=OTPStatus.ACTIVE).update(
                status=OTPStatus.SUPERSEDED
            )
        else:
            OTPRequest.objects.filter(
                user__isnull=True, destination=destination, purpose=purpose, status=OTPStatus.ACTIVE
            ).update(status=OTPStatus.SUPERSEDED)
        otp = OTPRequest.objects.create(
            user=user,
            purpose=purpose,
            channel=channel_type,
            destination=destination,
            salt=salt,
            code_hash=_hash(salt, code),
            max_attempts=cfg["MAX_ATTEMPTS"],
            expires_at=timezone.now() + timedelta(seconds=cfg["TTL_SECONDS"]),
            request_ip=get_context().client_ip,
        )
    minutes = cfg["TTL_SECONDS"] // 60
    message = (
        f"{code} is your SugarCane Connect {_PURPOSE_TEXT.get(purpose, 'verification')} code. "
        f"It is valid for {minutes} minutes. Do not share it with anyone."
    )
    if channel_type == OTPChannel.SMS:
        send_sms(destination, message, purpose=purpose, values=[code, str(minutes)])
        masked = mask_mobile(destination)
    else:
        send_mail("SugarCane Connect verification code", message, None, [destination])
        masked = mask_email(destination)
    audit.record(
        AuditAction.OTP_REQUESTED,
        actor=user,
        entity=user,
        entity_type="" if user else "mobile",
        entity_id="" if user else masked,
        changes={"purpose": purpose, "channel": channel_type, "destination": masked},
    )
    return otp


def issue(user: User, purpose: str) -> OTPRequest | None:
    """Create a new code for ``user`` (superseding older ones) and deliver it."""
    channel = _channel_for(user)
    if channel is None:
        logger.warning("No delivery channel for OTP user_id=%s purpose=%s", user.pk, purpose)
        return None
    return _create_and_deliver(user, purpose, *channel)


def issue_to_mobile(mobile: str, purpose: str) -> OTPRequest:
    """Send a code to a mobile number that may not belong to any account yet."""
    return _create_and_deliver(None, purpose, OTPChannel.SMS, mobile)


def _check(otp_queryset, code: str) -> tuple[OTPRequest | None, ServiceError | None]:
    code = (code or "").strip()
    with transaction.atomic():
        otp = otp_queryset.select_for_update().filter(status=OTPStatus.ACTIVE).order_by("-created_at").first()
        if otp is None or otp.is_expired:
            return otp, invalid_code_error()
        if not hmac.compare_digest(otp.code_hash, _hash(otp.salt, code)):
            otp.attempts += 1
            if otp.attempts >= otp.max_attempts:
                otp.status = OTPStatus.LOCKED
            otp.save(update_fields=["attempts", "status"])
            if otp.status == OTPStatus.LOCKED:
                return otp, ServiceError(
                    "Too many incorrect attempts. Please request a new code.",
                    code="otp_locked",
                    fields={"code": ["Too many incorrect attempts. Please request a new code."]},
                )
            return otp, invalid_code_error()
        otp.status = OTPStatus.USED
        otp.used_at = timezone.now()
        otp.save(update_fields=["status", "used_at"])
        return otp, None


def verify(user: User, purpose: str, code: str) -> OTPRequest:
    """Check ``code`` against the user's active OTP. Failed attempts are always persisted."""
    otp, error = _check(OTPRequest.objects.filter(user=user, purpose=purpose), code)
    if error is not None:
        audit.record(AuditAction.OTP_FAILED, actor=user, entity=user, changes={"purpose": purpose})
        raise error
    return otp


def verify_mobile(mobile: str, purpose: str, code: str) -> OTPRequest:
    """Check a code sent with ``issue_to_mobile``."""
    otp, error = _check(OTPRequest.objects.filter(user__isnull=True, destination=mobile, purpose=purpose), code)
    if error is not None:
        audit.record(
            AuditAction.OTP_FAILED, entity_type="mobile", entity_id=mask_mobile(mobile), changes={"purpose": purpose}
        )
        raise error
    return otp
