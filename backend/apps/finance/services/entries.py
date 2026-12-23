"""Advances, deductions and adjustments.

Each is recorded by one person and approved by another; only on approval does it reach the ledger.
An approved entry is never edited: it is reversed (with a reason) by a new ledger line.

Sign in the ledger: advance −, deduction −, adjustment + (credit) or − (debit).
"""

from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.farmers.models import Farmer, FarmerStatus
from apps.procurement.models import DeliveryStatus

from ..models import (
    Adjustment,
    AdjustmentDirection,
    Advance,
    Deduction,
    DeductionCategory,
    EntryStatus,
    EntryType,
    LedgerEntry,
)
from .common import ZERO, conflict, ensure_other_person, error, lock_account, money, next_number, post, require_reason

KINDS = {
    "advance": (Advance, "ADV", EntryType.ADVANCE, EntryType.ADVANCE_REVERSAL),
    "deduction": (Deduction, "DED", EntryType.DEDUCTION, EntryType.DEDUCTION_REVERSAL),
    "adjustment": (Adjustment, "ADJ", EntryType.ADJUSTMENT, EntryType.ADJUSTMENT_REVERSAL),
}


def kind_of(entry) -> str:
    return {Advance: "advance", Deduction: "deduction", Adjustment: "adjustment"}[type(entry)]


def _signed(entry) -> Decimal:
    if isinstance(entry, Adjustment) and entry.direction == AdjustmentDirection.CREDIT:
        return entry.amount
    return -entry.amount


def _label(entry) -> str:
    kind = kind_of(entry)
    if kind == "advance":
        return f"Advance {entry.number}: {entry.reason}"
    if kind == "deduction":
        return f"Deduction {entry.number} ({entry.category.name}): {entry.reason}"
    return f"Adjustment {entry.number} ({entry.get_direction_display().lower()}): {entry.reason}"


# --------------------------------------------------------------------------- categories
@transaction.atomic
def save_category(actor, data: dict, instance: DeductionCategory | None = None) -> DeductionCategory:
    category = instance or DeductionCategory(created_by=actor)
    for key in ("code", "name", "description", "is_active"):
        if key in data:
            value = data[key]
            setattr(category, key, value.strip() if isinstance(value, str) else value)
    category.code = category.code.upper()
    others = DeductionCategory.objects.exclude(pk=category.pk) if category.pk else DeductionCategory.objects.all()
    if others.filter(code=category.code).exists():
        raise conflict(f"The code {category.code} is already used.", "duplicate", "code")
    category.updated_by = actor
    category.save()
    audit.record(
        AuditAction.DEDUCTION_CATEGORY_SAVED,
        actor=actor,
        entity=category,
        changes={"code": category.code, "name": category.name, "is_active": category.is_active},
    )
    return category


# --------------------------------------------------------------------------- recording
@transaction.atomic
def create(actor, kind: str, data: dict):
    model, prefix, _, _ = KINDS[kind]
    farmer: Farmer = data["farmer"]
    if farmer.status == FarmerStatus.REJECTED:
        raise conflict("Money cannot be recorded for a rejected registration.", field="farmer")
    amount = money(data["amount"])
    if amount <= 0:
        raise error("The amount must be more than zero.", "amount")
    reason = require_reason(data.get("reason", ""), f"the {kind}")
    fields = {
        "farmer": farmer,
        "season": data.get("season"),
        "amount": amount,
        "reference": (data.get("reference") or "").strip()[:100],
        "reason": reason,
        "created_by": actor,
        "updated_by": actor,
    }
    if kind == "advance":
        advance_date = data.get("advance_date") or timezone.localdate()
        if advance_date > timezone.localdate():
            raise error("The advance date cannot be in the future.", "advance_date")
        fields["advance_date"] = advance_date
    if kind == "deduction":
        category = data.get("category")
        if category is None or not category.is_active:
            raise error("Choose a deduction category defined by the factory.", "category")
        if not fields["reference"]:
            raise error("Give the reference for this deduction (bill, voucher or order number).", "reference")
        fields["category"] = category
    if kind == "adjustment":
        fields["direction"] = data["direction"]
    delivery = data.get("delivery")
    if delivery is not None:
        if delivery.farmer_id != farmer.pk:
            raise error("This delivery belongs to another farmer.", "delivery")
        if delivery.status != DeliveryStatus.ACCEPTED:
            raise error("Only an accepted delivery can carry a deduction or adjustment.", "delivery")
        fields["delivery"] = delivery
    entry = model.objects.create(number=next_number(prefix), **fields)
    audit.record(
        AuditAction.FINANCE_ENTRY_CREATED,
        actor=actor,
        entity=entry,
        changes={"kind": kind, "amount": str(amount), "farmer": farmer.pk, "reason": reason},
    )
    return entry


def _lock(entry):
    return type(entry).objects.select_for_update().get(pk=entry.pk)


def approve(actor, entry, remarks: str = ""):
    with transaction.atomic():
        lock_account(entry.farmer)
        entry = _lock(entry)
        if entry.status != EntryStatus.PENDING:
            raise conflict("Only an entry waiting for approval can be approved.")
        ensure_other_person(actor, entry.created_by_id, kind_of(entry))
        kind = kind_of(entry)
        _, _, entry_type, _ = KINDS[kind]
        entry.status = EntryStatus.APPROVED
        entry.decided_by = actor
        entry.decided_at = timezone.now()
        entry.decision_remarks = (remarks or "").strip()[:500]
        entry.updated_by = actor
        entry.save()
        post(
            entry.farmer,
            entry_type,
            _signed(entry),
            key=f"{kind}:{entry.pk}",
            description=_label(entry),
            actor=actor,
            season=entry.season,
            delivery=getattr(entry, "delivery", None),
            entry_date=getattr(entry, "advance_date", None) or timezone.localdate(),
            **{kind: entry},
        )
        audit.record(
            AuditAction.FINANCE_ENTRY_APPROVED,
            actor=actor,
            entity=entry,
            changes={"kind": kind, "amount": str(entry.amount)},
        )
    return entry


@transaction.atomic
def reject(actor, entry, reason: str):
    entry = _lock(entry)
    if entry.status != EntryStatus.PENDING:
        raise conflict("Only an entry waiting for approval can be rejected.")
    ensure_other_person(actor, entry.created_by_id, kind_of(entry))
    entry.status = EntryStatus.REJECTED
    entry.decided_by = actor
    entry.decided_at = timezone.now()
    entry.decision_remarks = require_reason(reason, "rejecting it")
    entry.updated_by = actor
    entry.save()
    audit.record(
        AuditAction.FINANCE_ENTRY_REJECTED, actor=actor, entity=entry, changes={"reason": entry.decision_remarks}
    )
    return entry


@transaction.atomic
def cancel(actor, entry, reason: str):
    """The person who recorded it (or anyone with the same permission) withdraws it before approval."""
    entry = _lock(entry)
    if entry.status != EntryStatus.PENDING:
        raise conflict("Only an entry waiting for approval can be cancelled. Reverse an approved one.")
    entry.status = EntryStatus.CANCELLED
    entry.decision_remarks = require_reason(reason, "cancelling it")
    entry.updated_by = actor
    entry.save()
    audit.record(
        AuditAction.FINANCE_ENTRY_CANCELLED, actor=actor, entity=entry, changes={"reason": entry.decision_remarks}
    )
    return entry


def reverse(actor, entry, reason: str):
    """Undo an approved entry with an opposite ledger line. The original line stays."""
    with transaction.atomic():
        lock_account(entry.farmer)
        entry = _lock(entry)
        if entry.status != EntryStatus.APPROVED:
            raise conflict("Only an approved entry can be reversed.")
        reason = require_reason(reason, "reversing it")
        kind = kind_of(entry)
        _, _, _, reversal_type = KINDS[kind]
        entry.status = EntryStatus.REVERSED
        entry.reversed_by = actor
        entry.reversed_at = timezone.now()
        entry.reversal_reason = reason
        entry.updated_by = actor
        entry.save()
        try:
            post(
                entry.farmer,
                reversal_type,
                -_signed(entry),
                key=f"{kind}:{entry.pk}:reversal",
                description=f"Reversal of {entry.number}: {reason}",
                actor=actor,
                season=entry.season,
                delivery=getattr(entry, "delivery", None),
                **{kind: entry},
            )
        except IntegrityError as exc:  # pragma: no cover - guarded by the status check above
            raise conflict("Already reversed.") from exc
        audit.record(
            AuditAction.FINANCE_ENTRY_REVERSED, actor=actor, entity=entry, changes={"kind": kind, "reason": reason}
        )
    return entry


# --------------------------------------------------------------------------- advance recovery
def advance_recovery(farmer: Farmer) -> dict[int, dict]:
    """How much of each approved advance has been recovered from the farmer's credits.

    Credits (cane supply and credit adjustments, net of revisions and reversals) recover the oldest
    advances first; anything left is what deductions and payments draw on.
    """
    credit_types = [EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION]
    credits = (
        LedgerEntry.objects.filter(farmer=farmer, entry_type__in=credit_types).aggregate(t=Sum("amount"))["t"] or ZERO
    )
    credit_adjustments = (
        LedgerEntry.objects.filter(
            farmer=farmer,
            entry_type__in=[EntryType.ADJUSTMENT, EntryType.ADJUSTMENT_REVERSAL],
            adjustment__direction=AdjustmentDirection.CREDIT,
        ).aggregate(t=Sum("amount"))["t"]
        or ZERO
    )
    pool = max(ZERO, credits + credit_adjustments)
    result = {}
    for advance in Advance.objects.filter(farmer=farmer, status=EntryStatus.APPROVED).order_by("advance_date", "id"):
        recovered = min(advance.amount, pool)
        pool -= recovered
        remaining = advance.amount - recovered
        state = "RECOVERED" if remaining == 0 else ("PARTIAL" if recovered > 0 else "NOT_RECOVERED")
        result[advance.pk] = {"recovered": money(recovered), "remaining": money(remaining), "state": state}
    return result
