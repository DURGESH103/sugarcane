import re

from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator
from django.utils.translation import gettext as _

# Indian mobile numbers: 10 digits starting 6-9.
MOBILE_RE = re.compile(r"^[6-9]\d{9}$")
mobile_validator = RegexValidator(MOBILE_RE, "Enter a valid 10-digit Indian mobile number.")

# Staff usernames must start with a letter so they can never collide with farmer mobile numbers.
username_validator = RegexValidator(
    r"^[a-zA-Z][a-zA-Z0-9._-]{2,49}$",
    "Username must be 3-50 characters, start with a letter and use only letters, digits, '.', '_' or '-'.",
)


def normalize_mobile(value: str | None) -> str:
    """Strip spaces, dashes, a +91/91 country prefix or a leading 0."""
    if not value:
        return ""
    digits = re.sub(r"[\s\-()]", "", str(value))
    if digits.startswith("+91"):
        digits = digits[3:]
    elif len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


class LetterAndDigitValidator:
    """Passwords must contain at least one letter and one digit."""

    def validate(self, password, user=None):
        if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
            raise ValidationError(
                _("Password must contain at least one letter and one number."), code="password_no_mix"
            )

    def get_help_text(self):
        return _("Your password must contain at least one letter and one number.")
