"""The report catalogue. Every figure is a database query over the live records; nothing is estimated.

Date basis (shown to users with each report):

* cane *received* = accepted weight of a delivery, on the day its weighment was confirmed;
* daily deliveries = the delivery date entered at the gate;
* registrations = the day the farmer was registered;
* payments = the day paid, or the day prepared while not yet paid;
* pending payments = ledger balance at the end of the chosen day ("as of").
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from decimal import Decimal

from django.db.models import (
    Case,
    Count,
    DecimalField,
    F,
    IntegerField,
    Max,
    Min,
    Q,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce, ExtractMonth, ExtractYear, TruncMonth
from django.utils import timezone

from apps.accounts.constants import Perm
from apps.farmers.models import Farmer, FarmerStatus
from apps.finance.models import (
    OPEN_PAYMENT_STATUSES,
    Advance,
    Deduction,
    EntryStatus,
    EntryType,
    LedgerEntry,
    Payment,
    PaymentStatus,
)
from apps.procurement.models import CaneDelivery, DeliveryStatus
from apps.weighbridge.models import Weighment, WeighmentStatus
from apps.weighbridge.services.reports import build_report as weighbridge_days

from .filters import Filters, date_range, datetime_range, farmer_scope

ZERO = Decimal("0")
KG = DecimalField(max_digits=16, decimal_places=3)
MONEY = DecimalField(max_digits=16, decimal_places=2)
CANE = [EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION]
ADVANCES = [EntryType.ADVANCE, EntryType.ADVANCE_REVERSAL]
DEDUCTIONS = [EntryType.DEDUCTION, EntryType.DEDUCTION_REVERSAL]
ADJUSTMENTS = [EntryType.ADJUSTMENT, EntryType.ADJUSTMENT_REVERSAL]
PAYMENTS = [EntryType.PAYMENT, EntryType.PAYMENT_REVERSAL]
AWAITING = (FarmerStatus.PENDING, FarmerStatus.VERIFIED)


@dataclass(frozen=True)
class Column:
    key: str
    label: str
    #: text, date, int, qtl (quintals, 2 decimals), money (rupees, 2 decimals) or status
    kind: str = "text"
    total: bool = False


@dataclass
class Result:
    source: Sequence  # a QuerySet or a list; sliced for paging before ``shape`` runs
    count: int
    shape: Callable[[object], dict] = lambda row: row
    totals: dict = field(default_factory=dict)  # column key -> total
    summary: list[dict] = field(default_factory=list)  # [{label, value, kind}]


@dataclass(frozen=True)
class Report:
    key: str
    title: str
    group: str
    description: str
    date_basis: str
    permission: str
    export_permission: str
    filters: tuple[str, ...]
    columns: Callable[[object], list[Column]]
    build: Callable[[Filters, object], Result]
    required: tuple[str, ...] = ()


def q(kg) -> Decimal:
    """Kilograms → quintals, two decimals."""
    return (Decimal(kg or 0) / 100).quantize(Decimal("0.01"))


def rupees(value) -> Decimal:
    return Decimal(value or 0).quantize(Decimal("0.01"))


def _sum(expr, output=MONEY, **kw):
    return Coalesce(Sum(expr, **kw), Value(ZERO), output_field=output)


def _local_date(dt):
    return timezone.localdate(dt) if dt else None


def fixed(*cols: Column):
    return lambda user: list(cols)


def item(label: str, value, kind: str = "int") -> dict:
    return {"label": label, "value": value, "kind": kind}


# =========================================================================== farmers
def _farmers(f: Filters):
    qs = Farmer.objects.filter(farmer_scope(f, ""), datetime_range("registered_at", f))
    if f.farmer_status:
        qs = qs.filter(status=f.farmer_status)
    return qs


def _status_counts() -> dict:
    return {
        "farmers": Count("id"),
        "approved": Count("id", filter=Q(status=FarmerStatus.APPROVED)),
        "awaiting": Count("id", filter=Q(status__in=AWAITING)),
        "rejected": Count("id", filter=Q(status=FarmerStatus.REJECTED)),
        "suspended": Count("id", filter=Q(status=FarmerStatus.SUSPENDED)),
    }


def registrations(f: Filters, user) -> Result:
    qs = _farmers(f).select_related("village__taluka__district").order_by("registered_at", "id")
    c = qs.order_by().aggregate(**_status_counts())

    def shape(fm: Farmer) -> dict:
        return {
            "registered_on": _local_date(fm.registered_at),
            "application_ref": fm.application_ref,
            "farmer_code": fm.farmer_code or "",
            "full_name": fm.full_name,
            "mobile": fm.mobile,
            "village": fm.village.name,
            "taluka": fm.village.taluka.name,
            "district": fm.village.taluka.district.name,
            "source": fm.get_source_display(),
            "status": fm.get_status_display(),
            "decided_on": _local_date(fm.decided_at),
        }

    return Result(
        qs,
        c["farmers"],
        shape,
        summary=[
            item("Registrations", c["farmers"]),
            item("Approved", c["approved"]),
            item("Awaiting review", c["awaiting"]),
            item("Rejected", c["rejected"]),
            item("Suspended", c["suspended"]),
        ],
    )


def village_farmers(f: Filters, user) -> Result:
    qs = _farmers(f)
    rows = list(
        qs.order_by()
        .values("village_id", "village__name", "village__taluka__name", "village__taluka__district__name")
        .annotate(**_status_counts())
        .order_by("village__taluka__district__name", "village__taluka__name", "village__name")
    )
    totals = qs.order_by().aggregate(**_status_counts())

    def shape(r: dict) -> dict:
        return {
            "village": r["village__name"],
            "taluka": r["village__taluka__name"],
            "district": r["village__taluka__district__name"],
            **{k: r[k] for k in ("farmers", "approved", "awaiting", "rejected", "suspended")},
        }

    return Result(
        rows,
        len(rows),
        shape,
        totals=totals,
        summary=[item("Villages", len(rows)), item("Farmers", totals["farmers"]), item("Approved", totals["approved"])],
    )


# =========================================================================== cane received
def received(f: Filters):
    """Accepted deliveries, dated by the day the weighment was confirmed."""
    qs = Weighment.objects.filter(
        status=WeighmentStatus.COMPLETED,
        delivery__status=DeliveryStatus.ACCEPTED,
        delivery__accepted_weight_kg__isnull=False,
    ).filter(farmer_scope(f), date_range("confirmed_on", f))
    if f.season:
        qs = qs.filter(season_id=f.season)
    if f.variety:
        qs = qs.filter(delivery__variety_id=f.variety)
    return qs


def _received_totals(qs) -> dict:
    return qs.order_by().aggregate(
        deliveries=Count("id"),
        farmers=Count("farmer_id", distinct=True),
        accepted_kg=_sum("delivery__accepted_weight_kg", KG),
    )


def farmer_supply(f: Filters, user) -> Result:
    qs = received(f)
    rows = list(
        qs.order_by()
        .values("farmer_id", "farmer__farmer_code", "farmer__full_name", "farmer__village__name")
        .annotate(
            deliveries=Count("id"),
            accepted_kg=_sum("delivery__accepted_weight_kg", KG),
            first=Min("confirmed_on"),
            last=Max("confirmed_on"),
        )
        .order_by("-accepted_kg", "farmer__farmer_code")
    )
    t = _received_totals(qs)

    def shape(r: dict) -> dict:
        return {
            "farmer_code": r["farmer__farmer_code"] or "",
            "farmer": r["farmer__full_name"],
            "village": r["farmer__village__name"],
            "deliveries": r["deliveries"],
            "accepted_qtl": q(r["accepted_kg"]),
            "first_received": r["first"],
            "last_received": r["last"],
        }

    return Result(
        rows,
        len(rows),
        shape,
        totals={"deliveries": t["deliveries"], "accepted_qtl": q(t["accepted_kg"])},
        summary=[
            item("Farmers", t["farmers"]),
            item("Deliveries", t["deliveries"]),
            item("Cane received (qtl)", q(t["accepted_kg"]), "qtl"),
        ],
    )


def daily_deliveries(f: Filters, user) -> Result:
    qs = CaneDelivery.objects.filter(farmer_scope(f), date_range("delivery_date", f))
    if f.season:
        qs = qs.filter(season_id=f.season)
    if f.variety:
        qs = qs.filter(variety_id=f.variety)
    if f.delivery_status:
        qs = qs.filter(status=f.delivery_status)
    counts = qs.order_by().aggregate(
        deliveries=Count("id"),
        accepted_kg=_sum("accepted_weight_kg", KG, filter=Q(status=DeliveryStatus.ACCEPTED)),
        **{s.lower(): Count("id", filter=Q(status=s)) for s in DeliveryStatus.values},
    )
    qs = qs.select_related("farmer__village", "variety", "vehicle", "season").order_by(
        "delivery_date", "delivery_number"
    )

    def shape(d: CaneDelivery) -> dict:
        return {
            "delivery_date": d.delivery_date,
            "delivery_number": d.delivery_number,
            "farmer_code": d.farmer.farmer_code or "",
            "farmer": d.farmer.full_name,
            "village": d.farmer.village.name,
            "variety": d.variety.code,
            "vehicle": d.vehicle.registration_number if d.vehicle else "",
            "status": d.get_status_display(),
            "accepted_qtl": q(d.accepted_weight_kg) if d.status == DeliveryStatus.ACCEPTED else None,
        }

    return Result(
        qs,
        counts["deliveries"],
        shape,
        totals={"accepted_qtl": q(counts["accepted_kg"])},
        summary=[
            item("Deliveries", counts["deliveries"]),
            *[item(DeliveryStatus(s).label, counts[s.lower()]) for s in DeliveryStatus.values],
            item("Accepted cane (qtl)", q(counts["accepted_kg"]), "qtl"),
        ],
    )


def monthly_procurement(f: Filters, user) -> Result:
    qs = received(f)
    rows = list(
        qs.order_by()
        .annotate(month=TruncMonth("confirmed_on"))
        .values("month")
        .annotate(
            deliveries=Count("id"),
            farmers=Count("farmer_id", distinct=True),
            accepted_kg=_sum("delivery__accepted_weight_kg", KG),
        )
        .order_by("month")
    )
    t = _received_totals(qs)

    def shape(r: dict) -> dict:
        month = r["month"]
        return {
            "month": month.strftime("%b %Y") if month else "",
            "deliveries": r["deliveries"],
            "farmers": r["farmers"],
            "accepted_qtl": q(r["accepted_kg"]),
            "average_qtl": q(r["accepted_kg"] / r["deliveries"]) if r["deliveries"] else None,
        }

    return Result(
        rows,
        len(rows),
        shape,
        totals={"deliveries": t["deliveries"], "accepted_qtl": q(t["accepted_kg"])},
        summary=[
            item("Deliveries", t["deliveries"]),
            item("Farmers", t["farmers"]),
            item("Cane received (qtl)", q(t["accepted_kg"]), "qtl"),
        ],
    )


def annual_procurement(f: Filters, user) -> Result:
    """Indian financial year (April to March) × variety."""
    qs = received(f)
    year, month = ExtractYear("confirmed_on"), ExtractMonth("confirmed_on")
    fy = Case(When(Q(month__gte=4), then=F("year")), default=F("year") - 1, output_field=IntegerField())
    rows = list(
        qs.order_by()
        .annotate(year=year, month=month)
        .annotate(fy=fy)
        .values("fy", "delivery__variety__code", "delivery__variety__name")
        .annotate(
            deliveries=Count("id"),
            farmers=Count("farmer_id", distinct=True),
            accepted_kg=_sum("delivery__accepted_weight_kg", KG),
        )
        .order_by("fy", "delivery__variety__code")
    )
    t = _received_totals(qs)

    def shape(r: dict) -> dict:
        return {
            "financial_year": f"{r['fy']}-{(r['fy'] + 1) % 100:02d}",
            "variety": f"{r['delivery__variety__code']} · {r['delivery__variety__name']}"
            if r["delivery__variety__name"] and r["delivery__variety__name"] != r["delivery__variety__code"]
            else r["delivery__variety__code"],
            "deliveries": r["deliveries"],
            "farmers": r["farmers"],
            "accepted_qtl": q(r["accepted_kg"]),
        }

    return Result(
        rows,
        len(rows),
        shape,
        totals={"deliveries": t["deliveries"], "accepted_qtl": q(t["accepted_kg"])},
        summary=[item("Deliveries", t["deliveries"]), item("Cane received (qtl)", q(t["accepted_kg"]), "qtl")],
    )


def weighbridge(f: Filters, user) -> Result:
    qs = Weighment.objects.filter(status=WeighmentStatus.COMPLETED).filter(
        farmer_scope(f), date_range("confirmed_on", f)
    )
    if f.season:
        qs = qs.filter(season_id=f.season)
    if f.variety:
        qs = qs.filter(delivery__variety_id=f.variety)
    data = weighbridge_days(qs, "day")
    t = data["totals"]

    def shape(r: dict) -> dict:
        return {
            "day": r["key"],
            "weighments": r["weighments"],
            "manual": r["manual"],
            "corrected": r["corrected"],
            "gross_qtl": q(r["gross_kg"]),
            "tare_qtl": q(r["tare_kg"]),
            "net_qtl": q(r["net_kg"]),
        }

    in_progress = Weighment.objects.filter(status=WeighmentStatus.IN_PROGRESS).count()
    return Result(
        data["rows"],
        len(data["rows"]),
        shape,
        totals={
            "weighments": t["weighments"],
            "manual": t["manual"],
            "corrected": t["corrected"],
            "gross_qtl": q(t["gross_kg"]),
            "tare_qtl": q(t["tare_kg"]),
            "net_qtl": q(t["net_kg"]),
        },
        summary=[
            item("Completed weighments", t["weighments"]),
            item("Manual weights", t["manual"]),
            item("Corrected", t["corrected"]),
            item("Net cane (qtl)", q(t["net_kg"]), "qtl"),
            item("In progress now", in_progress),
        ],
    )


# =========================================================================== finance
def payments(f: Filters, user) -> Result:
    qs = Payment.objects.filter(farmer_scope(f))
    if f.date_from or f.date_to:
        qs = qs.filter(date_range("paid_on", f) | (Q(paid_on__isnull=True) & datetime_range("created_at", f)))
    if f.season:
        qs = qs.filter(season_id=f.season)
    if f.payment_status:
        qs = qs.filter(status=f.payment_status)
    c = qs.order_by().aggregate(
        n=Count("id"),
        total=_sum("amount"),
        paid=_sum("amount", filter=Q(status=PaymentStatus.PAID)),
        open=_sum("amount", filter=Q(status__in=OPEN_PAYMENT_STATUSES)),
        failed=Count("id", filter=Q(status=PaymentStatus.FAILED)),
    )
    qs = qs.select_related("farmer__village", "season").order_by("created_at", "id")

    def shape(p: Payment) -> dict:
        return {
            "number": p.number,
            "prepared_on": _local_date(p.created_at),
            "farmer_code": p.farmer.farmer_code or "",
            "farmer": p.farmer.full_name,
            "village": p.farmer.village.name,
            "season": p.season.name if p.season else "",
            "method": p.get_method_display(),
            "amount": p.amount,
            "status": p.get_status_display(),
            "paid_on": p.paid_on,
            "bank_reference": p.bank_reference or "",
            "reconciliation": p.get_reconciliation_status_display() if p.status == PaymentStatus.PAID else "",
        }

    return Result(
        qs,
        c["n"],
        shape,
        totals={"amount": rupees(c["total"])},
        summary=[
            item("Payments", c["n"]),
            item("Total amount", rupees(c["total"]), "money"),
            item("Paid", rupees(c["paid"]), "money"),
            item("Waiting for approval or the bank", rupees(c["open"]), "money"),
            item("Failed", c["failed"]),
        ],
    )


def pending_payments(f: Filters, user) -> Result:
    """Farmers the factory still owes, from the ledger up to the end of ``date_to`` (default today)."""
    as_of = f.date_to or timezone.localdate()
    ledger = LedgerEntry.objects.filter(farmer_scope(f), entry_date__lte=as_of)
    if f.season:
        ledger = ledger.filter(season_id=f.season)
    rows = list(
        ledger.order_by()
        .values("farmer_id", "farmer__farmer_code", "farmer__full_name", "farmer__village__name")
        .annotate(
            cane=_sum("amount", filter=Q(entry_type__in=CANE)),
            adjustments=_sum("amount", filter=Q(entry_type__in=ADJUSTMENTS)),
            advances=_sum("amount", filter=Q(entry_type__in=ADVANCES)),
            deductions=_sum("amount", filter=Q(entry_type__in=DEDUCTIONS)),
            paid=_sum("amount", filter=Q(entry_type__in=PAYMENTS)),
            balance=_sum("amount"),
        )
        .filter(balance__gt=0)
        .order_by("-balance", "farmer__farmer_code")
    )
    open_payments = Payment.objects.filter(
        status__in=OPEN_PAYMENT_STATUSES, farmer_id__in=[r["farmer_id"] for r in rows]
    )
    if f.season:
        open_payments = open_payments.filter(season_id=f.season)
    in_payment = dict(
        open_payments.order_by().values("farmer_id").annotate(t=Sum("amount")).values_list("farmer_id", "t")
    )
    for r in rows:
        r["in_payment"] = rupees(in_payment.get(r["farmer_id"]))

    def shape(r: dict) -> dict:
        return {
            "farmer_code": r["farmer__farmer_code"] or "",
            "farmer": r["farmer__full_name"],
            "village": r["farmer__village__name"],
            "cane_amount": rupees(r["cane"]),
            "adjustments": rupees(r["adjustments"]),
            "advances": rupees(-r["advances"]),
            "deductions": rupees(-r["deductions"]),
            "paid": rupees(-r["paid"]),
            "balance": rupees(r["balance"]),
            "in_payment": r["in_payment"],
            "to_pay": rupees(r["balance"] - r["in_payment"]),
        }

    shaped = [shape(r) for r in rows]
    money_keys = ("cane_amount", "adjustments", "advances", "deductions", "paid", "balance", "in_payment", "to_pay")
    totals = {k: rupees(sum((s[k] for s in shaped), ZERO)) for k in money_keys}
    return Result(
        shaped,
        len(shaped),
        totals=totals,
        summary=[
            item("As of", as_of, "date"),
            item("Farmers to pay", len(shaped)),
            item("Balance owed", totals["balance"], "money"),
            item("Already in payment", totals["in_payment"], "money"),
            item("Still to pay", totals["to_pay"], "money"),
        ],
    )


def ledger(f: Filters, user) -> Result:
    entries = LedgerEntry.objects.filter(farmer_id=f.farmer)
    if f.season:
        entries = entries.filter(season_id=f.season)
    opening = (
        rupees(entries.filter(entry_date__lt=f.date_from).aggregate(t=Sum("amount"))["t"]) if f.date_from else ZERO
    )
    shown = entries.filter(date_range("entry_date", f)).select_related("season").order_by("entry_date", "id")
    running = opening
    rows, credits, debits = [], ZERO, ZERO
    for e in shown:
        running += e.amount
        if e.amount > 0:
            credits += e.amount
        else:
            debits -= e.amount
        rows.append(
            {
                "entry_date": e.entry_date,
                "type": e.get_entry_type_display(),
                "description": e.description,
                "season": e.season.name if e.season else "",
                "credit": e.amount if e.amount > 0 else None,
                "debit": -e.amount if e.amount < 0 else None,
                "balance": running,
            }
        )
    return Result(
        rows,
        len(rows),
        totals={"credit": rupees(credits), "debit": rupees(debits)},
        summary=[
            item("Opening balance", opening, "money"),
            item("Credits", rupees(credits), "money"),
            item("Debits", rupees(debits), "money"),
            item("Closing balance", rupees(running), "money"),
        ],
    )


def _entries(model, f: Filters, date_q: Q):
    qs = model.objects.filter(farmer_scope(f), date_q)
    if f.season:
        qs = qs.filter(season_id=f.season)
    if f.entry_status:
        qs = qs.filter(status=f.entry_status)
    c = qs.order_by().aggregate(
        n=Count("id"),
        total=_sum("amount"),
        approved=_sum("amount", filter=Q(status=EntryStatus.APPROVED)),
        pending=Count("id", filter=Q(status=EntryStatus.PENDING)),
    )
    return qs, c


def _entry_summary(c, what: str) -> list[dict]:
    return [
        item(what, c["n"]),
        item("Total amount", rupees(c["total"]), "money"),
        item("Approved amount", rupees(c["approved"]), "money"),
        item("Waiting for approval", c["pending"]),
    ]


def advances(f: Filters, user) -> Result:
    qs, c = _entries(Advance, f, date_range("advance_date", f))
    qs = qs.select_related("farmer__village", "season").order_by("advance_date", "id")

    def shape(a: Advance) -> dict:
        return {
            "number": a.number,
            "advance_date": a.advance_date,
            "farmer_code": a.farmer.farmer_code or "",
            "farmer": a.farmer.full_name,
            "village": a.farmer.village.name,
            "season": a.season.name if a.season else "",
            "amount": a.amount,
            "reason": a.reason,
            "reference": a.reference,
            "status": a.get_status_display(),
            "decided_on": _local_date(a.decided_at),
        }

    return Result(qs, c["n"], shape, totals={"amount": rupees(c["total"])}, summary=_entry_summary(c, "Advances"))


def deductions(f: Filters, user) -> Result:
    qs, c = _entries(Deduction, f, datetime_range("created_at", f))
    qs = qs.select_related("farmer__village", "season", "category", "delivery").order_by("created_at", "id")

    def shape(d: Deduction) -> dict:
        return {
            "number": d.number,
            "recorded_on": _local_date(d.created_at),
            "farmer_code": d.farmer.farmer_code or "",
            "farmer": d.farmer.full_name,
            "village": d.farmer.village.name,
            "category": d.category.name,
            "delivery": d.delivery.delivery_number if d.delivery else "",
            "amount": d.amount,
            "reason": d.reason,
            "status": d.get_status_display(),
        }

    return Result(qs, c["n"], shape, totals={"amount": rupees(c["total"])}, summary=_entry_summary(c, "Deductions"))


def season_comparison(f: Filters, user) -> Result:
    from apps.seasons.models import Season

    cane = {
        r["season_id"]: r
        for r in received(f)
        .order_by()
        .values("season_id")
        .annotate(
            deliveries=Count("id"),
            farmers=Count("farmer_id", distinct=True),
            accepted_kg=_sum("delivery__accepted_weight_kg", KG),
        )
    }
    with_money = user.has_app_permission(Perm.FINANCE_VIEW)
    money = {}
    if with_money:
        money = {
            r["season_id"]: r
            for r in LedgerEntry.objects.filter(farmer_scope(f))
            .order_by()
            .values("season_id")
            .annotate(
                cane=_sum("amount", filter=Q(entry_type__in=CANE)),
                paid=_sum("amount", filter=Q(entry_type__in=PAYMENTS)),
            )
        }
    seasons = Season.objects.order_by("start_date")
    if f.season:
        seasons = seasons.filter(pk=f.season)
    rows = []
    for s in seasons:
        c = cane.get(s.pk, {"deliveries": 0, "farmers": 0, "accepted_kg": ZERO})
        row = {
            "season": s.name,
            "period": f"{s.start_date:%d-%m-%Y} to {s.end_date:%d-%m-%Y}",
            "status": s.get_status_display(),
            "farmers": c["farmers"],
            "deliveries": c["deliveries"],
            "accepted_qtl": q(c["accepted_kg"]),
            "average_qtl": q(c["accepted_kg"] / c["deliveries"]) if c["deliveries"] else None,
        }
        if with_money:
            m = money.get(s.pk, {"cane": ZERO, "paid": ZERO})
            row["cane_amount"] = rupees(m["cane"])
            row["paid"] = rupees(-m["paid"])
        rows.append(row)
    unlinked = money.get(None)
    if not f.season and unlinked and (unlinked["cane"] or unlinked["paid"]):
        # Payments (and entries) recorded without a season cannot be placed in one; show them apart.
        rows.append(
            {
                "season": "Not linked to a season",
                "period": "",
                "status": "",
                "farmers": None,
                "deliveries": None,
                "accepted_qtl": None,
                "average_qtl": None,
                "cane_amount": rupees(unlinked["cane"]),
                "paid": rupees(-unlinked["paid"]),
            }
        )
    return Result(rows, len(rows), summary=[item("Seasons", len(seasons))])


def _season_columns(user) -> list[Column]:
    cols = [
        Column("season", "Season"),
        Column("period", "Period"),
        Column("status", "Status", "status"),
        Column("farmers", "Farmers supplying", "int"),
        Column("deliveries", "Deliveries accepted", "int"),
        Column("accepted_qtl", "Cane received (qtl)", "qtl"),
        Column("average_qtl", "Average per delivery (qtl)", "qtl"),
    ]
    if user.has_app_permission(Perm.FINANCE_VIEW):
        cols += [Column("cane_amount", "Cane amount", "money"), Column("paid", "Paid to farmers", "money")]
    return cols


# =========================================================================== catalogue
LOCATION = ("village", "taluka", "district")
FARMERS, CANE_GROUP, WEIGHBRIDGE, FINANCE = "Farmers", "Cane procurement", "Weighbridge", "Farmer payments"
RECEIVED_BASIS = "Accepted weight, on the day the weighment was confirmed."

REPORTS: dict[str, Report] = {
    r.key: r
    for r in [
        Report(
            "farmer-registrations",
            "Farmer registrations",
            FARMERS,
            "Every farmer registered in the period, with where they live and the decision.",
            "Day the farmer was registered.",
            Perm.FARMERS_VIEW,
            Perm.FARMERS_EXPORT,
            ("date_from", "date_to", *LOCATION, "farmer_status"),
            fixed(
                Column("registered_on", "Registered", "date"),
                Column("application_ref", "Application"),
                Column("farmer_code", "Farmer ID"),
                Column("full_name", "Name"),
                Column("mobile", "Mobile"),
                Column("village", "Village"),
                Column("taluka", "Taluka"),
                Column("district", "District"),
                Column("source", "Registered by"),
                Column("status", "Status", "status"),
                Column("decided_on", "Decided", "date"),
            ),
            registrations,
        ),
        Report(
            "village-farmers",
            "Village-wise farmers",
            FARMERS,
            "How many farmers each village has, by registration status.",
            "Day the farmer was registered (leave the dates empty for all farmers).",
            Perm.FARMERS_VIEW,
            Perm.FARMERS_EXPORT,
            ("date_from", "date_to", *LOCATION, "farmer_status"),
            fixed(
                Column("village", "Village"),
                Column("taluka", "Taluka"),
                Column("district", "District"),
                Column("farmers", "Farmers", "int", True),
                Column("approved", "Approved", "int", True),
                Column("awaiting", "Awaiting review", "int", True),
                Column("rejected", "Rejected", "int", True),
                Column("suspended", "Suspended", "int", True),
            ),
            village_farmers,
        ),
        Report(
            "farmer-supply",
            "Farmer-wise cane supply",
            CANE_GROUP,
            "Cane received from each farmer, largest suppliers first.",
            RECEIVED_BASIS,
            Perm.DELIVERIES_VIEW,
            Perm.DELIVERIES_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "variety"),
            fixed(
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("deliveries", "Deliveries", "int", True),
                Column("accepted_qtl", "Cane received (qtl)", "qtl", True),
                Column("first_received", "First received", "date"),
                Column("last_received", "Last received", "date"),
            ),
            farmer_supply,
        ),
        Report(
            "daily-deliveries",
            "Daily cane deliveries",
            CANE_GROUP,
            "Each delivery recorded at the gate, with its status and accepted weight.",
            "Delivery date entered at the gate.",
            Perm.DELIVERIES_VIEW,
            Perm.DELIVERIES_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "variety", "delivery_status"),
            fixed(
                Column("delivery_date", "Date", "date"),
                Column("delivery_number", "Delivery"),
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("variety", "Variety"),
                Column("vehicle", "Vehicle"),
                Column("status", "Status", "status"),
                Column("accepted_qtl", "Accepted (qtl)", "qtl", True),
            ),
            daily_deliveries,
        ),
        Report(
            "monthly-procurement",
            "Monthly cane procurement",
            CANE_GROUP,
            "Cane received in each month.",
            RECEIVED_BASIS,
            Perm.DELIVERIES_VIEW,
            Perm.DELIVERIES_EXPORT,
            ("date_from", "date_to", "season", *LOCATION, "variety"),
            fixed(
                Column("month", "Month"),
                Column("deliveries", "Deliveries", "int", True),
                Column("farmers", "Farmers", "int"),
                Column("accepted_qtl", "Cane received (qtl)", "qtl", True),
                Column("average_qtl", "Average per delivery (qtl)", "qtl"),
            ),
            monthly_procurement,
        ),
        Report(
            "annual-procurement",
            "Annual cane procurement",
            CANE_GROUP,
            "Cane received in each financial year (April to March), by variety.",
            RECEIVED_BASIS,
            Perm.DELIVERIES_VIEW,
            Perm.DELIVERIES_EXPORT,
            ("date_from", "date_to", "season", *LOCATION, "variety"),
            fixed(
                Column("financial_year", "Financial year"),
                Column("variety", "Variety"),
                Column("deliveries", "Deliveries", "int", True),
                Column("farmers", "Farmers", "int"),
                Column("accepted_qtl", "Cane received (qtl)", "qtl", True),
            ),
            annual_procurement,
        ),
        Report(
            "weighbridge",
            "Weighbridge activity",
            WEIGHBRIDGE,
            "Completed weighments per day, with manual and corrected weights.",
            "Day the weighment was confirmed.",
            Perm.WEIGHBRIDGE_VIEW,
            Perm.WEIGHBRIDGE_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "variety"),
            fixed(
                Column("day", "Date", "date"),
                Column("weighments", "Weighments", "int", True),
                Column("manual", "Manual weights", "int", True),
                Column("corrected", "Corrected", "int", True),
                Column("gross_qtl", "Gross (qtl)", "qtl", True),
                Column("tare_qtl", "Tare (qtl)", "qtl", True),
                Column("net_qtl", "Net (qtl)", "qtl", True),
            ),
            weighbridge,
        ),
        Report(
            "farmer-payments",
            "Farmer payments",
            FINANCE,
            "Payments prepared, approved, paid or failed, with bank references.",
            "Day paid; for payments not yet paid, the day prepared.",
            Perm.FINANCE_VIEW,
            Perm.FINANCE_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "payment_status"),
            fixed(
                Column("number", "Payment"),
                Column("prepared_on", "Prepared", "date"),
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("season", "Season"),
                Column("method", "Method"),
                Column("amount", "Amount", "money", True),
                Column("status", "Status", "status"),
                Column("paid_on", "Paid on", "date"),
                Column("bank_reference", "Bank reference"),
                Column("reconciliation", "Reconciliation"),
            ),
            payments,
        ),
        Report(
            "pending-payments",
            "Pending farmer payments",
            FINANCE,
            "Farmers the factory still owes, and how much is already in payment.",
            "Ledger balance at the end of the 'To' date (today when empty). 'In payment' is the current open payments.",
            Perm.FINANCE_VIEW,
            Perm.FINANCE_EXPORT,
            ("date_to", "season", "farmer", *LOCATION),
            fixed(
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("cane_amount", "Cane amount", "money", True),
                Column("adjustments", "Adjustments", "money", True),
                Column("advances", "Advances", "money", True),
                Column("deductions", "Deductions", "money", True),
                Column("paid", "Paid", "money", True),
                Column("balance", "Balance", "money", True),
                Column("in_payment", "In payment", "money", True),
                Column("to_pay", "Still to pay", "money", True),
            ),
            pending_payments,
        ),
        Report(
            "ledger-statement",
            "Farmer ledger statement",
            FINANCE,
            "One farmer's account: every credit and debit with the running balance.",
            "Ledger entry date. The opening balance covers everything before the 'From' date.",
            Perm.FINANCE_VIEW,
            Perm.FINANCE_EXPORT,
            ("farmer", "season", "date_from", "date_to"),
            fixed(
                Column("entry_date", "Date", "date"),
                Column("type", "Type"),
                Column("description", "Details"),
                Column("season", "Season"),
                Column("credit", "Credit", "money", True),
                Column("debit", "Debit", "money", True),
                Column("balance", "Balance", "money"),
            ),
            ledger,
            required=("farmer",),
        ),
        Report(
            "advances",
            "Advances",
            FINANCE,
            "Advances given to farmers and their approval status.",
            "Advance date.",
            Perm.FINANCE_VIEW,
            Perm.FINANCE_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "entry_status"),
            fixed(
                Column("number", "Advance"),
                Column("advance_date", "Date", "date"),
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("season", "Season"),
                Column("amount", "Amount", "money", True),
                Column("reason", "Reason"),
                Column("reference", "Reference"),
                Column("status", "Status", "status"),
                Column("decided_on", "Decided", "date"),
            ),
            advances,
        ),
        Report(
            "deductions",
            "Deductions",
            FINANCE,
            "Deductions from farmers' cane amounts, by category.",
            "Day the deduction was recorded.",
            Perm.FINANCE_VIEW,
            Perm.FINANCE_EXPORT,
            ("date_from", "date_to", "season", "farmer", *LOCATION, "entry_status"),
            fixed(
                Column("number", "Deduction"),
                Column("recorded_on", "Recorded", "date"),
                Column("farmer_code", "Farmer ID"),
                Column("farmer", "Farmer"),
                Column("village", "Village"),
                Column("category", "Category"),
                Column("delivery", "Delivery"),
                Column("amount", "Amount", "money", True),
                Column("reason", "Reason"),
                Column("status", "Status", "status"),
            ),
            deductions,
        ),
        Report(
            "season-comparison",
            "Season comparison",
            CANE_GROUP,
            "Seasons side by side: farmers, deliveries and cane received (and money, for finance staff).",
            RECEIVED_BASIS,
            Perm.DELIVERIES_VIEW,
            Perm.DELIVERIES_EXPORT,
            ("season", *LOCATION),  # no variety filter: the money columns cannot be split by variety
            _season_columns,
            season_comparison,
        ),
    ]
}
