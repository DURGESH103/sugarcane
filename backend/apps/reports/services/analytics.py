"""Figures for the management dashboard. Each section appears only for people allowed to see it."""

from __future__ import annotations

from datetime import date, timedelta

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.accounts.constants import Perm
from apps.farmers.models import Farmer, FarmerStatus
from apps.finance.models import OPEN_PAYMENT_STATUSES, Payment, PaymentStatus
from apps.finance.services.statements import outstanding_queryset
from apps.procurement.models import CaneDelivery, DeliveryStatus
from apps.seasons.models import Season, SeasonStatus
from apps.weighbridge.models import AgentStatus, WeighbridgeDevice, Weighment, WeighmentStatus, WeightCorrection

from .definitions import KG, ZERO, _sum, q, received, rupees
from .filters import Filters, day_bounds


def financial_year_start(today: date) -> date:
    return date(today.year if today.month >= 4 else today.year - 1, 4, 1)


def _money(value) -> str:
    return f"{rupees(value):.2f}"


def _qtl(kg) -> str:
    return f"{q(kg):.2f}"


def _cane_totals(qs) -> dict:
    t = qs.order_by().aggregate(deliveries=Count("id"), kg=_sum("delivery__accepted_weight_kg", KG))
    return {"deliveries": t["deliveries"], "quintals": _qtl(t["kg"])}


def overview(user) -> dict:
    today = timezone.localdate()
    month_start = today.replace(day=1)
    fy_start = financial_year_start(today)
    season = Season.objects.filter(status=SeasonStatus.ACTIVE).first()
    data: dict = {
        "today": today.isoformat(),
        "financial_year": f"{fy_start.year}-{(fy_start.year + 1) % 100:02d}",
        "season": {"id": season.pk, "name": season.name} if season else None,
    }
    if user.has_app_permission(Perm.FARMERS_VIEW):
        c = Farmer.objects.aggregate(
            total=Count("id", filter=~Q(status=FarmerStatus.REJECTED)),
            active=Count("id", filter=Q(status=FarmerStatus.APPROVED)),
            pending=Count("id", filter=Q(status=FarmerStatus.PENDING)),
            verified=Count("id", filter=Q(status=FarmerStatus.VERIFIED)),
            suspended=Count("id", filter=Q(status=FarmerStatus.SUSPENDED)),
        )
        start, _ = day_bounds(Filters(date_from=month_start))
        c["registered_this_month"] = Farmer.objects.filter(registered_at__gte=start).count()
        data["farmers"] = c
    if user.has_app_permission(Perm.DELIVERIES_VIEW):
        data["cane"] = _cane(today, month_start, fy_start, season)
    if user.has_app_permission(Perm.WEIGHBRIDGE_VIEW):
        done_today = Weighment.objects.filter(status=WeighmentStatus.COMPLETED, confirmed_on=today)
        data["weighbridge"] = {
            "completed_today": done_today.count(),
            "net_today_quintals": _qtl(done_today.aggregate(t=Sum("net_kg"))["t"]),
            "manual_today": done_today.filter(Q(gross_source="MANUAL") | Q(tare_source="MANUAL")).count(),
            "in_progress": Weighment.objects.filter(status=WeighmentStatus.IN_PROGRESS).count(),
            "corrections_pending": WeightCorrection.objects.filter(status="PENDING").count(),
            "devices_active": WeighbridgeDevice.objects.filter(is_active=True).count(),
            "devices_connected": WeighbridgeDevice.objects.filter(
                is_active=True, agent_status=AgentStatus.CONNECTED
            ).count(),
        }
    if user.has_app_permission(Perm.FINANCE_VIEW):
        data["finance"] = _finance(month_start, season)
    return data


def _cane(today: date, month_start: date, fy_start: date, season) -> dict:
    base = received(Filters())
    out = {
        "today": _cane_totals(base.filter(confirmed_on=today)),
        "this_month": _cane_totals(base.filter(confirmed_on__gte=month_start, confirmed_on__lte=today)),
        "financial_year": _cane_totals(base.filter(confirmed_on__gte=fy_start, confirmed_on__lte=today)),
        "season": _cane_totals(base.filter(season=season)) if season else None,
        "at_gate": CaneDelivery.objects.filter(status__in=(DeliveryStatus.REGISTERED, DeliveryStatus.ARRIVED)).count(),
    }
    # Last 30 days, one point per day (days without cane are zero, not missing).
    first_day = today - timedelta(days=29)
    by_day = {
        r["confirmed_on"]: r
        for r in base.filter(confirmed_on__gte=first_day, confirmed_on__lte=today)
        .order_by()
        .values("confirmed_on")
        .annotate(deliveries=Count("id"), kg=_sum("delivery__accepted_weight_kg", KG))
    }
    out["daily"] = [
        {
            "date": (d := first_day + timedelta(days=i)).isoformat(),
            "deliveries": by_day.get(d, {}).get("deliveries", 0),
            "quintals": _qtl(by_day.get(d, {}).get("kg", ZERO)),
        }
        for i in range(30)
    ]
    # The financial year so far, month by month.
    months = []
    cursor = fy_start
    while cursor <= today:
        nxt = date(cursor.year + (cursor.month == 12), cursor.month % 12 + 1, 1)
        t = _cane_totals(base.filter(confirmed_on__gte=cursor, confirmed_on__lt=nxt))
        months.append({"month": cursor.strftime("%Y-%m"), "label": cursor.strftime("%b %Y"), **t})
        cursor = nxt
    out["monthly"] = months
    # Villages supplying most cane (current season, or the financial year without an active season).
    scope = base.filter(season=season) if season else base.filter(confirmed_on__gte=fy_start)
    villages = list(
        scope.order_by()
        .values("farmer__village_id", "farmer__village__name")
        .annotate(
            farmers=Count("farmer_id", distinct=True),
            deliveries=Count("id"),
            kg=_sum("delivery__accepted_weight_kg", KG),
        )
        .order_by("-kg", "farmer__village__name")
    )
    top = villages[:8]
    rest = villages[8:]
    out["villages"] = {
        "scope": "season" if season else "financial_year",
        "rows": [
            {
                "village": r["farmer__village__name"],
                "farmers": r["farmers"],
                "deliveries": r["deliveries"],
                "quintals": _qtl(r["kg"]),
            }
            for r in top
        ],
        "other_villages": len(rest),
        "other_quintals": _qtl(sum((r["kg"] for r in rest), ZERO)),
    }
    return out


def _finance(month_start: date, season) -> dict:
    outstanding = outstanding_queryset()
    payable = outstanding.filter(balance__gt=0).aggregate(n=Count("id"), t=Sum("balance"), p=Sum("in_payment"))
    paid = Payment.objects.filter(status=PaymentStatus.PAID)
    open_payments = Payment.objects.filter(status__in=OPEN_PAYMENT_STATUSES)
    return {
        "payable": {"farmers": payable["n"], "amount": _money(payable["t"])},
        "in_payment": _money(payable["p"]),
        "paid_total": _money(paid.aggregate(t=Sum("amount"))["t"]),
        "paid_this_month": _money(paid.filter(paid_on__gte=month_start).aggregate(t=Sum("amount"))["t"]),
        "paid_this_season": _money(paid.filter(season=season).aggregate(t=Sum("amount"))["t"]) if season else None,
        "open_payments": {
            "count": open_payments.count(),
            "amount": _money(open_payments.aggregate(t=Sum("amount"))["t"]),
            "waiting_approval": open_payments.filter(status=PaymentStatus.PREPARED).count(),
            "waiting_bank": open_payments.filter(status=PaymentStatus.APPROVED).count(),
        },
        "failed": Payment.objects.filter(status=PaymentStatus.FAILED).count(),
    }
