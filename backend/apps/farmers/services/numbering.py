"""Human-readable numbers: application references (APP-2026-000045) and Farmer IDs (SCF-000123)."""

import re

from django.db import IntegrityError, transaction
from django.utils import timezone

from ..models import Farmer, NumberSequence

FARMER_CODE_PREFIX = "SCF-"
FARMER_CODE_RE = re.compile(r"^SCF-(\d+)$")


def _next(name: str) -> int:
    """Increment and return a named counter. The row lock serialises concurrent callers."""
    with transaction.atomic():
        try:
            with transaction.atomic():
                NumberSequence.objects.get_or_create(name=name)
        except IntegrityError:
            pass  # created concurrently by another transaction
        seq = NumberSequence.objects.select_for_update().get(name=name)
        seq.last_value += 1
        seq.save(update_fields=["last_value"])
        return seq.last_value


def next_in_sequence(name: str) -> int:
    """Public counter used by other modules (crop registrations, deliveries)."""
    return _next(name)


def next_application_ref() -> str:
    year = timezone.localdate().year
    while True:
        ref = f"APP-{year}-{_next(f'application-{year}'):06d}"
        if not Farmer.objects.filter(application_ref=ref).exists():
            return ref


def next_farmer_code() -> str:
    while True:
        code = f"{FARMER_CODE_PREFIX}{_next('farmer-code'):06d}"
        if not Farmer.objects.filter(farmer_code=code).exists():  # an imported record may already use it
            return code


def reserve_imported_code(code: str) -> None:
    """Keep the counter ahead of imported SCF- numbers so new IDs never collide with them."""
    match = FARMER_CODE_RE.match(code)
    if not match:
        return
    value = int(match.group(1))
    with transaction.atomic():
        try:
            with transaction.atomic():
                NumberSequence.objects.get_or_create(name="farmer-code")
        except IntegrityError:
            pass
        seq = NumberSequence.objects.select_for_update().get(name="farmer-code")
        if seq.last_value < value:
            seq.last_value = value
            seq.save(update_fields=["last_value"])
