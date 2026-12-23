"""Shared finance helpers: money, the per-farmer lock, balances and ledger posting."""

from decimal import ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer
from apps.farmers.services.numbering import next_in_sequence

from ..models import OPEN_PAYMENT_STATUSES, FarmerAccount, LedgerEntry, Payment

PAISA = Decimal("0.01")
ZERO = Decimal("0.00")


def money(value) -> Decimal:
    """Round to the paisa, half up (the agreed rounding rule)."""
    return Decimal(value).quantize(PAISA, rounding=ROUND_HALF_UP)


def cane_amount(net_kg: Decimal, rate_per_tonne: Decimal) -> Decimal:
    """Amount for one delivery: tonnes (kg / 1000, exact) × rate per tonne, rounded once to the paisa."""
    return money(Decimal(net_kg) / Decimal(1000) * Decimal(rate_per_tonne))


def error(
    message: str, field: str | None = None, code: str = "validation_error", status_code: int = 400
) -> ServiceError:
    return ServiceError(message, code=code, status_code=status_code, fields={field: [message]} if field else None)


def conflict(message: str, code: str = "invalid_status", field: str | None = None) -> ServiceError:
    return error(message, field, code, 409)


def require_reason(text: str, what: str, field: str = "reason", minimum: int = 5) -> str:
    text = (text or "").strip()
    if len(text) < minimum:
        raise error(f"Give a reason for {what}.", field)
    return text[:500]


def ensure_other_person(actor, creator_id: int | None, what: str) -> None:
    """Two-person rule: the one who prepared something cannot approve it."""
    if creator_id is not None and actor.pk == creator_id:
        raise ServiceError(
            f"You prepared this {what}; someone else must approve it.", code="same_person", status_code=403
        )


def lock_account(farmer: Farmer) -> FarmerAccount:
    """Serialise all money operations of one farmer (row lock on the farmer's account)."""
    try:
        with transaction.atomic():
            FarmerAccount.objects.get_or_create(farmer=farmer)
    except IntegrityError:
        pass  # created at the same moment by another transaction
    return FarmerAccount.objects.select_for_update().get(farmer=farmer)


def balance(farmer: Farmer) -> Decimal:
    total = LedgerEntry.objects.filter(farmer=farmer).aggregate(total=Sum("amount"))["total"]
    return money(total or ZERO)


def reserved_by_open_payments(farmer: Farmer, exclude_payment: int | None = None) -> Decimal:
    qs = Payment.objects.filter(farmer=farmer, status__in=OPEN_PAYMENT_STATUSES)
    if exclude_payment:
        qs = qs.exclude(pk=exclude_payment)
    return money(qs.aggregate(total=Sum("amount"))["total"] or ZERO)


def available_to_pay(farmer: Farmer, exclude_payment: int | None = None) -> Decimal:
    return balance(farmer) - reserved_by_open_payments(farmer, exclude_payment)


def post(
    farmer: Farmer, entry_type: str, amount: Decimal, *, key: str, description: str, actor=None, **fields
) -> LedgerEntry:
    """Append one ledger line. ``key`` is unique per source event, so nothing is posted twice."""
    try:
        with transaction.atomic():
            return LedgerEntry.objects.create(
                farmer=farmer,
                entry_type=entry_type,
                amount=money(amount),
                posting_key=key,
                description=description[:300],
                entry_date=fields.pop("entry_date", None) or timezone.localdate(),
                posted_by=actor if getattr(actor, "pk", None) else None,
                **fields,
            )
    except IntegrityError as exc:
        raise conflict("This transaction has already been posted to the ledger.", "duplicate_posting") from exc


def next_number(prefix: str) -> str:
    year = timezone.localdate().year
    return f"{prefix}-{year}-{next_in_sequence(f'finance-{prefix.lower()}-{year}'):06d}"


def actor_label(actor) -> str:
    return f"{actor.full_name} ({actor.role.name})" if getattr(actor, "pk", None) else "System"
