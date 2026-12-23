"""Crop registrations: register, edit, harvest, cancel and reopen; every status change is kept."""

from datetime import date
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.models import FarmerStatus
from apps.farmers.services.numbering import next_in_sequence
from apps.seasons.models import Season

from ..models import OPEN_CROP_STATUSES, CropRegistration, CropStatus, CropStatusHistory, LandRecord
from .land import planted_area_by_season

EDITABLE_FIELDS = ("variety", "crop_type", "planting_date", "planted_area", "expected_harvest_date", "remarks")


def _error(message: str, field: str | None = None, code: str = "validation_error", status_code: int = 400):
    return ServiceError(message, code=code, status_code=status_code, fields={field: [message]} if field else None)


def _conflict(message: str, code: str = "invalid_status", field: str | None = None) -> ServiceError:
    return _error(message, field, code, 409)


def _actor_label(actor) -> str:
    if actor is None or not getattr(actor, "pk", None):
        return "System"
    return f"{actor.full_name} ({actor.role.name})"


def _history(crop: CropRegistration, from_status: str, to_status: str, actor, remarks: str = "") -> None:
    CropStatusHistory.objects.create(
        crop=crop,
        from_status=from_status,
        to_status=to_status,
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=_actor_label(actor),
        remarks=(remarks or "")[:500],
    )


def next_registration_number(season: Season) -> str:
    while True:
        number = f"CR-{season.code}-{next_in_sequence(f'crop-{season.pk}'):06d}"
        if not CropRegistration.objects.filter(registration_number=number).exists():
            return number


def _require_reason(reason: str, what: str) -> str:
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise _error(f"Give a reason for {what}.", "reason")
    return reason[:500]


def _check_dates(planting: date, expected: date, completed: date | None = None) -> None:
    today = timezone.localdate()
    if planting > today:
        raise _error("The planting date cannot be in the future.", "planting_date")
    if expected <= planting:
        raise _error("The expected harvest date must be after the planting date.", "expected_harvest_date")
    if completed is not None:
        if completed < planting:
            raise _error("The harvest cannot finish before the cane was planted.", "harvest_completed_on")
        if completed > today:
            raise _error("The harvest completion date cannot be in the future.", "harvest_completed_on")


def _check_area(land: LandRecord, season: Season, area: Decimal, exclude_crop: int | None = None) -> None:
    used = planted_area_by_season(land, exclude_crop=exclude_crop).get(season.pk, Decimal("0"))
    free = land.area - used
    if area > free:
        unit = land.area_unit.name.lower()
        raise _error(
            f"Only {free.normalize():f} {unit} of this land is free in {season.name} "
            f"({land.area.normalize():f} {unit} in total, {used.normalize():f} {unit} already registered).",
            "planted_area",
            "area_exceeded",
            409,
        )


def _lock_land(land: LandRecord) -> LandRecord:
    return LandRecord.objects.select_for_update().select_related("area_unit", "farmer").get(pk=land.pk)


@transaction.atomic
def register_crop(actor, land: LandRecord, data: dict) -> CropRegistration:
    """Register this season's cane on a plot, or record a past season's harvested crop."""
    land = _lock_land(land)
    if not land.is_active:
        raise _conflict("Crops cannot be registered on archived land.")
    if land.farmer.status == FarmerStatus.REJECTED:
        raise _conflict("Crops cannot be registered for a rejected registration.")
    season: Season = data["season"]
    completed_on = data.get("harvest_completed_on")
    if season.is_closed and completed_on is None:
        raise _error(
            f"Season {season.name} is closed. Only past crops can be recorded: enter the harvest completion date.",
            "harvest_completed_on",
        )
    variety = data["variety"]
    if not variety.is_active:
        raise _error(f"The variety {variety.code} is no longer in use.", "variety")
    _check_dates(data["planting_date"], data["expected_harvest_date"], completed_on)
    _check_area(land, season, data["planted_area"])

    status = CropStatus.HARVESTED if completed_on else CropStatus.REGISTERED
    crop = CropRegistration(
        registration_number=next_registration_number(season),
        land=land,
        farmer=land.farmer,
        season=season,
        variety=variety,
        crop_type=data.get("crop_type") or CropRegistration._meta.get_field("crop_type").default,
        planting_date=data["planting_date"],
        planted_area=data["planted_area"],
        planted_area_hectares=land.area_unit.to_hectares(data["planted_area"]),
        expected_harvest_date=data["expected_harvest_date"],
        harvest_completed_on=completed_on,
        status=status,
        remarks=(data.get("remarks") or "").strip(),
        created_by=actor,
        updated_by=actor,
    )
    crop.save()
    _history(crop, "", status, actor, "Recorded as a past crop." if completed_on else "Crop registered.")
    audit.record(
        AuditAction.CROP_REGISTERED,
        actor=actor,
        entity=crop,
        changes={
            "land": land.pk,
            "farmer": land.farmer_id,
            "season": season.name,
            "variety": variety.code,
            "planted_area": str(crop.planted_area),
            "status": status,
        },
    )
    return crop


def _lock(crop: CropRegistration) -> CropRegistration:
    return CropRegistration.objects.select_for_update().select_related("season", "land__area_unit").get(pk=crop.pk)


def _ensure_editable(crop: CropRegistration) -> None:
    if crop.season.is_closed:
        raise _conflict(f"Season {crop.season.name} is closed, so this crop can no longer change.")


@transaction.atomic
def update_crop(actor, crop: CropRegistration, data: dict) -> CropRegistration:
    crop = _lock(crop)
    _ensure_editable(crop)
    if not crop.is_open:
        raise _conflict(f"A {crop.get_status_display().lower()} crop cannot be edited.")
    changes = {}
    for key in EDITABLE_FIELDS:
        if key in data and getattr(crop, key) != data[key]:
            old = getattr(crop, key)
            changes[key] = {"from": getattr(old, "pk", str(old)), "to": getattr(data[key], "pk", str(data[key]))}
            setattr(crop, key, data[key].strip() if isinstance(data[key], str) else data[key])
    if not changes:
        return crop
    if "variety" in changes and not crop.variety.is_active:
        raise _error(f"The variety {crop.variety.code} is no longer in use.", "variety")
    if "planting_date" in changes or "expected_harvest_date" in changes:
        _check_dates(crop.planting_date, crop.expected_harvest_date)
    if "planted_area" in changes:
        land = _lock_land(crop.land)
        _check_area(land, crop.season, crop.planted_area, exclude_crop=crop.pk)
        crop.planted_area_hectares = land.area_unit.to_hectares(crop.planted_area)
    crop.updated_by = actor
    crop.save()
    audit.record(AuditAction.CROP_UPDATED, actor=actor, entity=crop, changes=changes)
    return crop


def _change_status(actor, crop: CropRegistration, to_status: str, remarks: str = "", **fields) -> CropRegistration:
    from_status = crop.status
    crop.status = to_status
    for key, value in fields.items():
        setattr(crop, key, value)
    crop.updated_by = actor
    crop.save()
    _history(crop, from_status, to_status, actor, remarks)
    audit.record(
        AuditAction.CROP_STATUS_CHANGED,
        actor=actor,
        entity=crop,
        changes={"from": from_status, "to": to_status, "remarks": remarks, **{k: str(v) for k, v in fields.items()}},
    )
    return crop


def _date_or_today(value: date | None, crop: CropRegistration, field: str) -> date:
    value = value or timezone.localdate()
    if value > timezone.localdate():
        raise _error("The date cannot be in the future.", field)
    if value < crop.planting_date:
        raise _error("The date cannot be before the planting date.", field)
    return value


@transaction.atomic
def start_harvest(actor, crop: CropRegistration, on: date | None = None, remarks: str = "") -> CropRegistration:
    crop = _lock(crop)
    _ensure_editable(crop)
    if crop.status != CropStatus.REGISTERED:
        raise _conflict("Harvest can only start on a registered crop.")
    started = _date_or_today(on, crop, "date")
    return _change_status(actor, crop, CropStatus.HARVESTING, remarks or "Harvest started.", harvest_started_on=started)


@transaction.atomic
def complete_harvest(actor, crop: CropRegistration, on: date | None = None, remarks: str = "") -> CropRegistration:
    crop = _lock(crop)
    _ensure_editable(crop)
    if crop.status not in OPEN_CROP_STATUSES:
        raise _conflict(f"A {crop.get_status_display().lower()} crop cannot be marked harvested.")
    completed = _date_or_today(on, crop, "date")
    if crop.harvest_started_on and completed < crop.harvest_started_on:
        raise _error("The harvest cannot finish before it started.", "date")
    return _change_status(
        actor,
        crop,
        CropStatus.HARVESTED,
        remarks or "Harvest completed.",
        harvest_completed_on=completed,
        harvest_started_on=crop.harvest_started_on or completed,
    )


@transaction.atomic
def cancel_crop(actor, crop: CropRegistration, reason: str) -> CropRegistration:
    crop = _lock(crop)
    _ensure_editable(crop)
    if crop.status not in OPEN_CROP_STATUSES:
        raise _conflict(f"A {crop.get_status_display().lower()} crop cannot be cancelled.")
    reason = _require_reason(reason, "cancelling the crop")
    from apps.procurement.models import CLOSED_UNSUCCESSFUL_STATUSES

    if crop.deliveries.exclude(status__in=CLOSED_UNSUCCESSFUL_STATUSES).exists():
        raise _conflict("Cane from this crop has already been delivered, so it cannot be cancelled.", "has_deliveries")
    return _change_status(actor, crop, CropStatus.CANCELLED, reason, status_reason=reason)


@transaction.atomic
def reopen_harvest(actor, crop: CropRegistration, reason: str) -> CropRegistration:
    crop = _lock(crop)
    _ensure_editable(crop)
    if crop.status != CropStatus.HARVESTED:
        raise _conflict("Only a harvested crop can be reopened.")
    reason = _require_reason(reason, "reopening the harvest")
    return _change_status(actor, crop, CropStatus.HARVESTING, reason, harvest_completed_on=None, status_reason=reason)


def mark_harvesting_on_arrival(actor, crop: CropRegistration, arrived_on: date) -> None:
    """First cane from a registered crop reached the factory: its harvest has started.
    Called inside the delivery transaction."""
    crop = _lock(crop)
    if crop.status == CropStatus.REGISTERED:
        _change_status(
            actor,
            crop,
            CropStatus.HARVESTING,
            "Harvest started: first cane delivery arrived.",
            harvest_started_on=max(arrived_on, crop.planting_date),
        )
