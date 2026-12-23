"""Land records: add, edit, archive and restore. Records are archived, never deleted."""

import re
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer, FarmerStatus

from ..models import OPEN_CROP_STATUSES, CropRegistration, CropStatus, LandRecord

EDITABLE_FIELDS = ("village", "survey_number", "khata_number", "area", "area_unit", "irrigation_type", "remarks")


def survey_key(value: str) -> str:
    """Compare survey numbers without case or spacing: '123 / 4a' and '123/4A' are the same plot."""
    return re.sub(r"\s+", "", (value or "").upper())


def _active_key(land: LandRecord) -> str:
    return f"{land.farmer_id}:{land.village_id}:{land.survey_key}"


def _conflict(message: str, code: str = "conflict", field: str | None = None) -> ServiceError:
    return ServiceError(message, code=code, status_code=409, fields={field: [message]} if field else None)


def _check_farmer(farmer: Farmer) -> None:
    if farmer.status == FarmerStatus.REJECTED:
        raise _conflict("Land cannot be added for a rejected registration.", "invalid_status")


def _ensure_not_duplicate(land: LandRecord) -> None:
    clash = (
        LandRecord.objects.filter(
            farmer_id=land.farmer_id, village_id=land.village_id, survey_key=land.survey_key, is_active=True
        )
        .exclude(pk=land.pk)
        .exists()
    )
    if clash:
        raise _conflict(
            f"This farmer already has survey number {land.survey_number} in {land.village.name}.",
            "duplicate",
            "survey_number",
        )


def same_plot_elsewhere(land: LandRecord):
    """Other farmers' active records for the same village and survey number (possible co-owners)."""
    return (
        LandRecord.objects.select_related("farmer")
        .filter(village_id=land.village_id, survey_key=land.survey_key, is_active=True)
        .exclude(farmer_id=land.farmer_id)
    )


def _value(value):
    if hasattr(value, "pk"):
        return value.pk
    return str(value) if value is not None else None


def _save(land: LandRecord) -> None:
    try:
        with transaction.atomic():
            land.save()
    except IntegrityError as exc:
        raise _conflict(
            f"This farmer already has survey number {land.survey_number} in this village.", "duplicate", "survey_number"
        ) from exc


@transaction.atomic
def create_land(actor, farmer: Farmer, data: dict) -> LandRecord:
    farmer = Farmer.objects.select_for_update().get(pk=farmer.pk)
    _check_farmer(farmer)
    land = LandRecord(farmer=farmer, created_by=actor, updated_by=actor)
    for key in EDITABLE_FIELDS:
        if key in data:
            value = data[key]
            setattr(land, key, value.strip() if isinstance(value, str) else value)
    land.survey_key = survey_key(land.survey_number)
    land.area_hectares = land.area_unit.to_hectares(land.area)
    land.active_key = _active_key(land)
    _ensure_not_duplicate(land)
    _save(land)
    audit.record(
        AuditAction.LAND_CREATED,
        actor=actor,
        entity=land,
        changes={
            "farmer": farmer.pk,
            "village": land.village_id,
            "survey_number": land.survey_number,
            "area": str(land.area),
            "area_unit": land.area_unit.code,
        },
    )
    return land


def planted_area_by_season(land: LandRecord, exclude_crop: int | None = None) -> dict[int, Decimal]:
    qs = CropRegistration.objects.filter(land=land).exclude(status=CropStatus.CANCELLED)
    if exclude_crop:
        qs = qs.exclude(pk=exclude_crop)
    return {row["season_id"]: row["total"] for row in qs.values("season_id").annotate(total=Sum("planted_area"))}


@transaction.atomic
def update_land(actor, land: LandRecord, data: dict) -> LandRecord:
    land = LandRecord.objects.select_for_update().select_related("area_unit", "village").get(pk=land.pk)
    if not land.is_active:
        raise _conflict("Restore this land record before editing it.", "invalid_status")
    changes = {}
    for key in EDITABLE_FIELDS:
        if key not in data:
            continue
        value = data[key]
        value = value.strip() if isinstance(value, str) else value
        if getattr(land, key) != value:
            changes[key] = {"from": _value(getattr(land, key)), "to": _value(value)}
            setattr(land, key, value)
    if not changes:
        return land
    has_crops = CropRegistration.objects.filter(land=land).exclude(status=CropStatus.CANCELLED).exists()
    if has_crops and ("area_unit" in changes or "village" in changes or "survey_number" in changes):
        raise _conflict(
            "Crops are registered on this land, so its village, survey number and unit cannot change. "
            "Archive it and add a new record if the plot itself is different.",
            "has_crops",
        )
    if "area" in changes:
        largest = max(planted_area_by_season(land).values(), default=Decimal("0"))
        if land.area < largest:
            raise ServiceError(
                f"Crops of {largest.normalize():f} {land.area_unit.name.lower()} are registered on this land in one season; "
                "the area cannot be smaller.",
                code="area_exceeded",
                status_code=409,
                fields={"area": ["Smaller than the area already planted."]},
            )
    land.survey_key = survey_key(land.survey_number)
    land.area_hectares = land.area_unit.to_hectares(land.area)
    land.active_key = _active_key(land)
    land.updated_by = actor
    _ensure_not_duplicate(land)
    _save(land)
    if "area" in changes or "area_unit" in changes:
        for crop in CropRegistration.objects.filter(land=land):
            crop.planted_area_hectares = land.area_unit.to_hectares(crop.planted_area)
            crop.save(update_fields=["planted_area_hectares", "updated_at"])
    audit.record(AuditAction.LAND_UPDATED, actor=actor, entity=land, changes=changes)
    return land


@transaction.atomic
def archive_land(actor, land: LandRecord, reason: str) -> LandRecord:
    land = LandRecord.objects.select_for_update().get(pk=land.pk)
    if not land.is_active:
        raise _conflict("This land record is already archived.", "invalid_status")
    reason = (reason or "").strip()
    if len(reason) < 5:
        message = "Give a reason for archiving this land record."
        raise ServiceError(message, code="validation_error", fields={"reason": [message]})
    if CropRegistration.objects.filter(land=land, status__in=OPEN_CROP_STATUSES).exists():
        raise _conflict(
            "This land has a crop that is still registered or being harvested. Complete or cancel it first.",
            "has_open_crops",
        )
    land.is_active = False
    land.active_key = None
    land.archived_at = timezone.now()
    land.archived_by = actor
    land.archive_reason = reason[:500]
    land.updated_by = actor
    land.save()
    audit.record(AuditAction.LAND_ARCHIVED, actor=actor, entity=land, changes={"reason": land.archive_reason})
    return land


@transaction.atomic
def restore_land(actor, land: LandRecord) -> LandRecord:
    land = LandRecord.objects.select_for_update().select_related("village", "farmer").get(pk=land.pk)
    if land.is_active:
        raise _conflict("This land record is not archived.", "invalid_status")
    _check_farmer(land.farmer)
    land.is_active = True
    land.active_key = _active_key(land)
    land.archived_at = None
    land.archived_by = None
    land.archive_reason = ""
    land.updated_by = actor
    _ensure_not_duplicate(land)
    _save(land)
    audit.record(AuditAction.LAND_RESTORED, actor=actor, entity=land, changes={})
    return land
