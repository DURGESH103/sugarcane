"""Payment calculation: price each accepted delivery and post its cane credit to the ledger.

Pricing date: the date the weighment was confirmed (agreed default). Quantity: the delivery's
accepted net weight. The calculation always uses today's approved rates and weights; posting brings
the ledger in line, adding a revision entry for any difference (a corrected weight or a rate that
became applicable later), so every change is a visible line, never an edit.
"""

from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.procurement.models import CaneDelivery, DeliveryStatus
from apps.weighbridge.models import Weighment, WeighmentStatus

from ..models import EntryType, LedgerEntry
from .common import ZERO, cane_amount, lock_account, post
from .rates import applicable_rate


def _deliveries(season_id: int | None, farmer_id: int | None, delivery_ids: list[int] | None = None):
    qs = CaneDelivery.objects.filter(status=DeliveryStatus.ACCEPTED, accepted_weight_kg__isnull=False).select_related(
        "farmer__village", "variety", "season"
    )
    if season_id:
        qs = qs.filter(season_id=season_id)
    if farmer_id:
        qs = qs.filter(farmer_id=farmer_id)
    if delivery_ids:
        qs = qs.filter(pk__in=delivery_ids)
    return qs.order_by("farmer_id", "accepted_at", "id")


def _pricing_dates(delivery_ids: list[int]) -> dict[int, object]:
    return dict(
        Weighment.objects.filter(delivery_id__in=delivery_ids, status=WeighmentStatus.COMPLETED).values_list(
            "delivery_id", "confirmed_on"
        )
    )


def _posted(delivery_ids: list[int]) -> dict[int, Decimal]:
    rows = (
        LedgerEntry.objects.filter(
            delivery_id__in=delivery_ids, entry_type__in=[EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION]
        )
        .values("delivery_id")
        .annotate(total=Sum("amount"))
    )
    return {row["delivery_id"]: row["total"] or ZERO for row in rows}


def calculate(
    season_id: int | None = None, farmer_id: int | None = None, delivery_ids: list[int] | None = None
) -> list[dict]:
    """What each accepted delivery should be credited, and what is already posted."""
    deliveries = list(_deliveries(season_id, farmer_id, delivery_ids))
    ids = [d.pk for d in deliveries]
    dates = _pricing_dates(ids)
    posted = _posted(ids)
    rows = []
    for d in deliveries:
        pricing_date = dates.get(d.pk) or (d.accepted_at.date() if d.accepted_at else None)
        rate = applicable_rate(d.season_id, d.variety_id, pricing_date) if pricing_date else None
        amount = cane_amount(d.accepted_weight_kg, rate.rate_per_tonne) if rate else None
        already = posted.get(d.pk, ZERO)
        if rate is None:
            state = "RATE_MISSING"
        elif already == ZERO and d.pk not in posted:
            state = "READY"
        elif amount == already:
            state = "POSTED"
        else:
            state = "REVISION"
        rows.append(
            {
                "delivery": d,
                "pricing_date": pricing_date,
                "quantity_kg": d.accepted_weight_kg,
                "rate": rate,
                "amount": amount,
                "posted": already,
                "difference": (amount - already) if amount is not None else None,
                "state": state,
            }
        )
    return rows


def post_credits(
    actor, season_id: int | None = None, farmer_id: int | None = None, delivery_ids: list[int] | None = None
) -> dict:
    """Post credits for deliveries that are READY or need a REVISION. Each farmer's account is locked
    while its lines are posted, and every amount is recalculated under the lock."""
    by_farmer = defaultdict(list)
    for row in calculate(season_id, farmer_id, delivery_ids):
        if row["state"] in ("READY", "REVISION"):
            by_farmer[row["delivery"].farmer_id].append(row["delivery"].pk)
    posted = revised = 0
    total = ZERO
    for ids in by_farmer.values():
        with transaction.atomic():
            farmer = CaneDelivery.objects.select_related("farmer").get(pk=ids[0]).farmer
            lock_account(farmer)
            for row in calculate(delivery_ids=ids):  # fresh under the lock
                if row["state"] not in ("READY", "REVISION"):
                    continue
                d = row["delivery"]
                seq = (
                    LedgerEntry.objects.filter(
                        delivery=d, entry_type__in=[EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION]
                    ).count()
                    + 1
                )
                tonnes = (d.accepted_weight_kg / 1000).normalize()
                rate = row["rate"]
                if row["state"] == "READY":
                    entry_type = EntryType.CANE_CREDIT
                    description = f"Cane {d.delivery_number}: {tonnes:f} t × ₹{rate.rate_per_tonne}/t"
                    posted += 1
                else:
                    entry_type = EntryType.CANE_CREDIT_REVISION
                    description = f"Revision of {d.delivery_number}: now {tonnes:f} t × ₹{rate.rate_per_tonne}/t (was ₹{row['posted']})"
                    revised += 1
                post(
                    d.farmer,
                    entry_type,
                    row["difference"],
                    key=f"cane:{d.pk}:{seq}",
                    description=description,
                    actor=actor,
                    season=d.season,
                    delivery=d,
                    quantity_kg=d.accepted_weight_kg,
                    rate=rate,
                    rate_per_tonne=rate.rate_per_tonne,
                    entry_date=row["pricing_date"],
                )
                total += row["difference"]
    result = {"posted": posted, "revised": revised, "amount": str(total)}
    if posted or revised:
        audit.record(
            AuditAction.CANE_CREDITS_POSTED,
            actor=actor,
            entity_type="finance.LedgerEntry",
            changes={**result, "season": season_id, "farmer": farmer_id},
        )
    return result
