"""Farmer self-registration: prove the mobile number, then submit or check an application."""

from django.conf import settings
from django.core import signing

from apps.accounts.constants import OTPPurpose
from apps.accounts.services import otp_service
from apps.core.exceptions import ServiceError

from ..models import Farmer, FarmerStatus, RegistrationSource
from . import duplicates, lifecycle

_SALT = "farmers.registration"


def request_code(mobile: str) -> dict:
    otp_service.enforce_request_limits(f"registration:{mobile}")
    otp_service.issue_to_mobile(mobile, OTPPurpose.REGISTRATION)
    cfg = settings.OTP
    return {
        "detail": "A verification code has been sent to this mobile number.",
        "expires_in": cfg["TTL_SECONDS"],
        "resend_after": cfg["RESEND_COOLDOWN_SECONDS"],
    }


def _latest_application(mobile: str) -> Farmer | None:
    return Farmer.objects.filter(mobile=mobile).order_by("-registered_at", "-id").first()


def verify_code(mobile: str, code: str) -> dict:
    otp_service.verify_mobile(mobile, OTPPurpose.REGISTRATION, code)
    token = signing.dumps({"mobile": mobile}, salt=_SALT, compress=True)
    existing = _latest_application(mobile)
    return {
        "registration_token": token,
        "expires_in": settings.FARMERS["REGISTRATION_TOKEN_TTL_SECONDS"],
        "application": application_summary(existing) if existing else None,
    }


def mobile_from_token(token: str) -> str:
    try:
        data = signing.loads(token or "", salt=_SALT, max_age=settings.FARMERS["REGISTRATION_TOKEN_TTL_SECONDS"])
    except signing.SignatureExpired as exc:
        raise ServiceError(
            "Your verification has expired. Please verify your mobile number again.",
            code="registration_expired",
            status_code=401,
        ) from exc
    except signing.BadSignature as exc:
        raise ServiceError(
            "Please verify your mobile number first.", code="registration_token_invalid", status_code=401
        ) from exc
    return data["mobile"]


def application_summary(farmer: Farmer) -> dict:
    return {
        "application_ref": farmer.application_ref,
        "farmer_code": farmer.farmer_code if farmer.status in (FarmerStatus.APPROVED, FarmerStatus.SUSPENDED) else None,
        "status": farmer.status,
        "status_label": farmer.get_status_display(),
        "registered_at": farmer.registered_at,
        "reason": farmer.status_reason if farmer.status == FarmerStatus.REJECTED else "",
        "documents": [
            {"doc_type": d.doc_type, "label": d.get_doc_type_display(), "status": d.status, "remarks": d.remarks}
            for d in farmer.documents.all()
        ],
    }


def status_for_token(token: str) -> dict | None:
    existing = _latest_application(mobile_from_token(token))
    return application_summary(existing) if existing else None


def submit(token: str, data: dict, bank_data: dict, uploads: dict) -> Farmer:
    mobile = mobile_from_token(token)
    existing = Farmer.objects.filter(active_mobile=mobile).first()
    if existing is not None:
        raise ServiceError(
            f"This mobile number already has a registration ({existing.farmer_code or existing.application_ref}).",
            code="already_registered",
            status_code=409,
            fields={"mobile": ["This mobile number is already registered."]},
        )
    duplicates.ensure_mobile_available(mobile)
    return lifecycle.create_farmer(
        None,
        {**data, "mobile": mobile},
        bank_data,
        source=RegistrationSource.SELF,
        uploads=uploads,
        is_mobile_verified=True,
    )
