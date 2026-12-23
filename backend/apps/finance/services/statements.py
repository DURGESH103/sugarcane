"""Read models: a farmer's statement, outstanding balances and the finance dashboard."""

from decimal import Decimal

from django.db.models import Count, DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from apps.farmers.models import Farmer
from apps.procurement.models import CaneDelivery, DeliveryStatus

from ..models import (
    OPEN_PAYMENT_STATUSES,
    Adjustment,
    Advance,
    CaneRate,
    Deduction,
    EntryStatus,
    EntryType,
    LedgerEntry,
    Payment,
    PaymentStatus,
    RateStatus,
    ReconciliationStatus,
)
from .common import ZERO, money, reserved_by_open_payments
from .credits import calculate
from .entries import advance_recovery

MONEY_FIELD = DecimalField(max_digits=16, decimal_places=2)
GROUPS = {
    "cane": [EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION],
    "advances": [EntryType.ADVANCE, EntryType.ADVANCE_REVERSAL],
    "deductions": [EntryType.DEDUCTION, EntryType.DEDUCTION_REVERSAL],
    "adjustments": [EntryType.ADJUSTMENT, EntryType.ADJUSTMENT_REVERSAL],
    "payments": [EntryType.PAYMENT, EntryType.PAYMENT_REVERSAL],
}


def _totals(qs) -> dict:
    return {
        name: money(qs.filter(entry_type__in=types).aggregate(t=Sum("amount"))["t"] or ZERO)
        for name, types in GROUPS.items()
    }


def farmer_statement(farmer: Farmer, season_id: int | None = None) -> dict:
    """Everything a farmer (or staff) needs to see about one account, with the agreed formula:
    outstanding = cane + adjustments − advances − deductions − payments (signs are in the ledger)."""
    entries = LedgerEntry.objects.filter(farmer=farmer)
    if season_id:
        entries = entries.filter(season_id=season_id)
    totals = _totals(entries)
    accepted = CaneDelivery.objects.filter(farmer=farmer, status=DeliveryStatus.ACCEPTED)
    if season_id:
        accepted = accepted.filter(season_id=season_id)
    accepted_kg = accepted.aggregate(t=Sum("accepted_weight_kg"))["t"] or 0
    rates_used = (
        CaneRate.objects.filter(ledger_entries__farmer=farmer, **({"season_id": season_id} if season_id else {}))
        .select_related("season", "variety")
        .distinct()
    )
    unposted = [
        r
        for r in calculate(season_id=season_id, farmer_id=farmer.pk)
        if r["state"] in ("READY", "REVISION", "RATE_MISSING")
    ]
    balance = money(entries.aggregate(t=Sum("amount"))["t"] or ZERO)
    recovery = advance_recovery(farmer)
    return {
        "accepted_kg": f"{Decimal(accepted_kg):.3f}",
        "accepted_deliveries": accepted.count(),
        "cane_amount": str(totals["cane"]),
        "adjustments": str(totals["adjustments"]),
        "advances": str(-totals["advances"]),
        "deductions": str(-totals["deductions"]),
        "payments": str(-totals["payments"]),
        "balance": str(balance),
        "in_payment": str(reserved_by_open_payments(farmer)) if not season_id else "0.00",
        "not_yet_priced": len(unposted),
        "advance_remaining": str(money(sum((v["remaining"] for v in recovery.values()), ZERO))),
        "rates": [
            {
                "id": r.pk,
                "season": r.season.name,
                "variety": r.variety.code if r.variety else "All varieties",
                "rate_per_tonne": str(r.rate_per_tonne),
                "effective_from": r.effective_from.isoformat(),
            }
            for r in rates_used
        ],
    }


def outstanding_queryset(season_id: int | None = None):
    """Farmers with a balance, newest-dues first. Balance comes from the ledger; payments in progress
    are shown separately because they are not paid yet."""
    ledger = LedgerEntry.objects.filter(farmer=OuterRef("pk"))
    if season_id:
        ledger = ledger.filter(season_id=season_id)
    balance = Subquery(
        ledger.order_by().values("farmer").annotate(t=Sum("amount")).values("t")[:1], output_field=MONEY_FIELD
    )
    in_payment = Subquery(
        Payment.objects.filter(farmer=OuterRef("pk"), status__in=OPEN_PAYMENT_STATUSES)
        .order_by()
        .values("farmer")
        .annotate(t=Sum("amount"))
        .values("t")[:1],
        output_field=MONEY_FIELD,
    )
    zero = Value(ZERO, output_field=MONEY_FIELD)
    return (
        Farmer.objects.select_related("village")
        .annotate(balance=Coalesce(balance, zero), in_payment=Coalesce(in_payment, zero))
        .exclude(balance=0)
    )


def dashboard() -> dict:
    ledger = LedgerEntry.objects.all()
    totals = _totals(ledger)
    outstanding = outstanding_queryset()
    payable = outstanding.filter(balance__gt=0).aggregate(n=Count("id"), t=Sum("balance"))
    owing = outstanding.filter(balance__lt=0).aggregate(n=Count("id"), t=Sum("balance"))
    unposted = [r for r in calculate() if r["state"] != "POSTED"]
    return {
        "totals": {k: str(v) for k, v in totals.items()},
        "payable": {"farmers": payable["n"], "amount": str(money(payable["t"] or ZERO))},
        "farmers_owing": {"farmers": owing["n"], "amount": str(money(-(owing["t"] or ZERO)))},
        "to_price": {
            "ready": sum(1 for r in unposted if r["state"] == "READY"),
            "revision": sum(1 for r in unposted if r["state"] == "REVISION"),
            "rate_missing": sum(1 for r in unposted if r["state"] == "RATE_MISSING"),
        },
        "approvals": {
            "rates": CaneRate.objects.filter(status=RateStatus.PENDING).count(),
            "advances": Advance.objects.filter(status=EntryStatus.PENDING).count(),
            "deductions": Deduction.objects.filter(status=EntryStatus.PENDING).count(),
            "adjustments": Adjustment.objects.filter(status=EntryStatus.PENDING).count(),
            "payments": Payment.objects.filter(status=PaymentStatus.PREPARED).count(),
        },
        "payments": {
            "approved_waiting_bank": Payment.objects.filter(status=PaymentStatus.APPROVED).count(),
            "failed": Payment.objects.filter(status=PaymentStatus.FAILED).count(),
            "unreconciled": Payment.objects.filter(status=PaymentStatus.PAID)
            .exclude(reconciliation_status=ReconciliationStatus.MATCHED)
            .count(),
            "mismatched": Payment.objects.filter(reconciliation_status=ReconciliationStatus.MISMATCH).count(),
        },
        "credits_this_month": str(
            money(
                ledger.filter(entry_type__in=GROUPS["cane"], entry_date__gte=_month_start()).aggregate(t=Sum("amount"))[
                    "t"
                ]
                or ZERO
            )
        ),
        "paid_this_month": str(
            money(
                -(
                    ledger.filter(entry_type__in=GROUPS["payments"], entry_date__gte=_month_start()).aggregate(
                        t=Sum("amount")
                    )["t"]
                    or ZERO
                )
            )
        ),
    }


def _month_start():
    from django.utils import timezone

    today = timezone.localdate()
    return today.replace(day=1)
