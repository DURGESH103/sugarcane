"""Cane varieties and area units, kept by the factory."""

from django.db import IntegrityError, transaction
from django.db.models import F
from django.db.models.functions import Round

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import AreaUnit, CaneVariety, CropRegistration, LandRecord


def _duplicate(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="duplicate", status_code=409, fields={field: [message]})


def _apply(instance, data: dict) -> dict:
    changes = {}
    for key, value in data.items():
        value = value.strip() if isinstance(value, str) else value
        if getattr(instance, key, None) != value or instance.pk is None:
            changes[key] = str(value) if value is not None else None
        setattr(instance, key, value)
    return changes


@transaction.atomic
def save_variety(actor, data: dict, instance: CaneVariety | None = None) -> CaneVariety:
    code = data.get("code", getattr(instance, "code", "")).strip()
    others = CaneVariety.objects.exclude(pk=instance.pk) if instance else CaneVariety.objects.all()
    if others.filter(code__iexact=code).exists():
        raise _duplicate("code", f"The variety {code} already exists.")
    variety = instance or CaneVariety(created_by=actor)
    if "name" in data and not data["name"].strip():
        data = {**data, "name": code}
    changes = _apply(variety, data)
    if not variety.name:
        variety.name = variety.code
    variety.updated_by = actor
    try:
        with transaction.atomic():
            variety.save()
    except IntegrityError as exc:
        raise _duplicate("code", f"The variety {code} already exists.") from exc
    if changes:
        audit.record(
            AuditAction.MASTER_UPDATED if instance else AuditAction.MASTER_CREATED,
            actor=actor,
            entity=variety,
            changes={"type": "cane_variety", **changes},
        )
    return variety


def _recalculate_hectares(unit: AreaUnit) -> None:
    """Keep stored hectare figures in step after a unit's size changes."""
    lands = LandRecord.objects.filter(area_unit=unit)
    crops = CropRegistration.objects.filter(land__area_unit=unit)
    if unit.hectares_per_unit is None:
        lands.update(area_hectares=None)
        crops.update(planted_area_hectares=None)
        return
    lands.update(area_hectares=Round(F("area") * unit.hectares_per_unit, 4))
    crops.update(planted_area_hectares=Round(F("planted_area") * unit.hectares_per_unit, 4))


@transaction.atomic
def save_unit(actor, data: dict, instance: AreaUnit | None = None) -> AreaUnit:
    if instance is not None:
        instance = AreaUnit.objects.select_for_update().get(pk=instance.pk)
        if instance.is_system:
            raise ServiceError(
                f"{instance.name} is a standard unit and cannot be changed.", code="invalid_status", status_code=409
            )
    code = data.get("code", getattr(instance, "code", "")).strip().upper()
    data = {**data, "code": code} if "code" in data else data
    others = AreaUnit.objects.exclude(pk=instance.pk) if instance else AreaUnit.objects.all()
    if others.filter(code__iexact=code).exists():
        raise _duplicate("code", f"The unit code {code} is already used.")
    name = data.get("name", getattr(instance, "name", "")).strip()
    if others.filter(name__iexact=name).exists():
        raise _duplicate("name", f"A unit named {name} already exists.")
    unit = instance or AreaUnit(created_by=actor)
    old_factor = unit.hectares_per_unit
    changes = _apply(unit, data)
    unit.updated_by = actor
    try:
        with transaction.atomic():
            unit.save()
    except IntegrityError as exc:
        raise _duplicate("code", f"The unit code {code} is already used.") from exc
    if instance is not None and old_factor != unit.hectares_per_unit:
        _recalculate_hectares(unit)
    if changes:
        audit.record(
            AuditAction.MASTER_UPDATED if instance else AuditAction.MASTER_CREATED,
            actor=actor,
            entity=unit,
            changes={"type": "area_unit", **changes},
        )
    return unit
