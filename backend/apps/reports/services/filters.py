"""Report filters: parsed and checked once, then applied by each report to its own query."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone

from apps.core.exceptions import ServiceError
from apps.farmers.models import FarmerStatus
from apps.finance.models import EntryStatus, PaymentStatus
from apps.procurement.models import DeliveryStatus

CHOICES = {
    "delivery_status": DeliveryStatus,
    "payment_status": PaymentStatus,
    "farmer_status": FarmerStatus,
    "entry_status": EntryStatus,
}
IDS = ("farmer", "village", "taluka", "district", "season", "variety")
DATES = ("date_from", "date_to")
ALL = (*DATES, *IDS, *CHOICES)

LABELS = {
    "date_from": "From",
    "date_to": "To",
    "farmer": "Farmer",
    "village": "Village",
    "taluka": "Taluka",
    "district": "District",
    "season": "Season",
    "variety": "Variety",
    "delivery_status": "Delivery status",
    "payment_status": "Payment status",
    "farmer_status": "Registration status",
    "entry_status": "Approval status",
}


@dataclass
class Filters:
    date_from: date | None = None
    date_to: date | None = None
    farmer: int | None = None
    village: int | None = None
    taluka: int | None = None
    district: int | None = None
    season: int | None = None
    variety: int | None = None
    delivery_status: str | None = None
    payment_status: str | None = None
    farmer_status: str | None = None
    entry_status: str | None = None
    #: Human-readable description of what was applied, for screens and export headers.
    applied: list[dict] = field(default_factory=list)

    def as_params(self) -> dict:
        out = {}
        for name in ALL:
            value = getattr(self, name)
            if value is not None:
                out[name] = value.isoformat() if isinstance(value, date) else value
        return out


def _bad(name: str, message: str) -> ServiceError:
    return ServiceError(message, code="validation_error", fields={name: [message]})


def _date(name: str, raw: str) -> date:
    try:
        return date.fromisoformat(raw)
    except ValueError as exc:
        raise _bad(name, "Enter the date as YYYY-MM-DD.") from exc


def parse(params, allowed: tuple[str, ...], required: tuple[str, ...] = ()) -> Filters:
    """Read the filters a report accepts from query parameters. Others are ignored."""
    f = Filters()
    for name in allowed:
        raw = (params.get(name) or "").strip()
        if not raw:
            continue
        if name in DATES:
            setattr(f, name, _date(name, raw))
        elif name in IDS:
            if not raw.isdigit():
                raise _bad(name, f"Choose a {LABELS[name].lower()} from the list.")
            setattr(f, name, int(raw))
        else:
            if raw not in CHOICES[name].values:
                raise _bad(name, f"Choose a valid {LABELS[name].lower()}.")
            setattr(f, name, raw)
    for name in required:
        if getattr(f, name) is None:
            raise _bad(name, f"Choose a {LABELS[name].lower()} for this report.")
    if f.date_from and f.date_to and f.date_from > f.date_to:
        raise _bad("date_to", "The end date must be on or after the start date.")
    _describe(f)
    return f


def _describe(f: Filters) -> None:
    from apps.farmers.models import Farmer
    from apps.land.models import CaneVariety
    from apps.locations.models import District, Taluka, Village
    from apps.seasons.models import Season

    models = {
        "farmer": Farmer,
        "village": Village,
        "taluka": Taluka,
        "district": District,
        "season": Season,
        "variety": CaneVariety,
    }
    for name in ALL:
        value = getattr(f, name)
        if value is None:
            continue
        if name in DATES:
            text = value.strftime("%d-%m-%Y")
        elif name in IDS:
            obj = models[name].objects.filter(pk=value).first()
            if obj is None:
                raise _bad(name, f"That {LABELS[name].lower()} does not exist.")
            if name == "farmer":
                text = f"{obj.full_name} ({obj.farmer_code or obj.application_ref})"
            elif name == "variety":
                text = obj.code
            else:
                text = obj.name
        else:
            text = CHOICES[name](value).label
        f.applied.append({"key": name, "label": LABELS[name], "value": text})


def day_bounds(f: Filters) -> tuple[datetime | None, datetime | None]:
    """Start of ``date_from`` and start of the day after ``date_to``, in factory time."""
    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(f.date_from, time.min), tz) if f.date_from else None
    end = timezone.make_aware(datetime.combine(f.date_to + timedelta(days=1), time.min), tz) if f.date_to else None
    return start, end


def datetime_range(field_name: str, f: Filters) -> Q:
    """Q for a DateTimeField within the chosen days (no database time-zone functions needed)."""
    start, end = day_bounds(f)
    q = Q()
    if start:
        q &= Q(**{f"{field_name}__gte": start})
    if end:
        q &= Q(**{f"{field_name}__lt": end})
    return q


def date_range(field_name: str, f: Filters) -> Q:
    q = Q()
    if f.date_from:
        q &= Q(**{f"{field_name}__gte": f.date_from})
    if f.date_to:
        q &= Q(**{f"{field_name}__lte": f.date_to})
    return q


def farmer_scope(f: Filters, path: str = "farmer__") -> Q:
    """Farmer, village and district filters; ``path`` leads from the model to the farmer."""
    q = Q()
    if f.farmer:
        q &= Q(**{f"{path}pk": f.farmer})
    if f.village:
        q &= Q(**{f"{path}village_id": f.village})
    if f.taluka:
        q &= Q(**{f"{path}village__taluka_id": f.taluka})
    if f.district:
        q &= Q(**{f"{path}village__taluka__district_id": f.district})
    return q
