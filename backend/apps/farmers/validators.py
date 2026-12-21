"""Input rules shared by registration, staff forms and imports."""

import re
from datetime import date

from django.core.exceptions import ValidationError

IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")
ACCOUNT_NUMBER_RE = re.compile(r"^\d{9,18}$")
PINCODE_RE = re.compile(r"^[1-9]\d{5}$")
FARMER_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{2,19}$")
_NAME_FORBIDDEN = re.compile(r"[\d<>{}\[\]|\\/;:\"@#$%^&*=+_!?~`]")
_HONORIFICS = {"shri", "shree", "sri", "smt", "shrimati", "mr", "mrs", "ms", "kum", "km", "late", "dr"}


def clean_name(value: str, label: str = "Name") -> str:
    """Collapse whitespace; allow letters in any script plus spaces, dots, apostrophes and hyphens."""
    value = " ".join((value or "").split())
    if len(value) < 2:
        raise ValidationError(f"{label} must have at least 2 characters.")
    if len(value) > 150:
        raise ValidationError(f"{label} must have at most 150 characters.")
    if _NAME_FORBIDDEN.search(value):
        raise ValidationError(f"{label} can contain only letters, spaces, dots, apostrophes and hyphens.")
    return value


def name_key(value: str) -> str:
    """Order-insensitive normalised form used to spot the same person entered differently.

    "Shri Patil Ganesh R." and "ganesh r patil" give the same key.
    """
    tokens = re.sub(r"[.'\-]", " ", (value or "").casefold()).split()
    tokens = [t for t in tokens if t not in _HONORIFICS]
    return " ".join(sorted(tokens))[:150]


def clean_ifsc(value: str) -> str:
    value = (value or "").strip().upper()
    if not IFSC_RE.match(value):
        raise ValidationError("Enter a valid 11-character IFSC code, for example SBIN0001234.")
    return value


def clean_account_number(value: str) -> str:
    value = re.sub(r"[\s-]", "", value or "")
    if not ACCOUNT_NUMBER_RE.match(value):
        raise ValidationError("Enter the bank account number: 9 to 18 digits.")
    if len(set(value)) == 1:
        raise ValidationError("Enter a real bank account number.")
    return value


def clean_pincode(value: str) -> str:
    value = (value or "").strip()
    if not PINCODE_RE.match(value):
        raise ValidationError("Enter a valid 6-digit PIN code.")
    return value


def clean_date_of_birth(value: date | None) -> date | None:
    if value is None:
        return None
    today = date.today()
    age = today.year - value.year - ((today.month, today.day) < (value.month, value.day))
    if value > today:
        raise ValidationError("Date of birth cannot be in the future.")
    if age < 18:
        raise ValidationError("Farmers must be at least 18 years old to register.")
    if age > 110:
        raise ValidationError("Check the date of birth.")
    return value


def clean_farmer_code(value: str) -> str:
    value = (value or "").strip().upper()
    if not FARMER_CODE_RE.match(value):
        raise ValidationError("Farmer ID may contain only letters, digits and hyphens (3-20 characters).")
    return value
