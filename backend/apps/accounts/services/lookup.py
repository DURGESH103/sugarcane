from django.db.models import Q

from ..models import User
from ..validators import MOBILE_RE, normalize_mobile


def find_user_by_identifier(identifier: str) -> User | None:
    """Find a user by username, email or mobile number (case-insensitive)."""
    identifier = (identifier or "").strip()
    if not identifier:
        return None
    mobile = normalize_mobile(identifier)
    query = Q(username__iexact=identifier) | Q(email__iexact=identifier)
    if MOBILE_RE.match(mobile):
        query |= Q(mobile=mobile)
    return User.objects.select_related("role").filter(query).first()


def mask_mobile(mobile: str) -> str:
    return f"******{mobile[-4:]}" if mobile and len(mobile) >= 4 else "******"


def mask_email(email: str) -> str:
    if not email or "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    return f"{local[:1]}***@{domain}"
