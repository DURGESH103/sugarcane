"""Transporters and vehicles."""

import re

from django.db import IntegrityError, transaction

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import OPEN_DELIVERY_STATUSES, Transporter, Vehicle

REGISTRATION_RE = re.compile(r"^[A-Z0-9]{4,15}$")


def normalize_registration(value: str) -> str:
    """'br 22 ab-1234' → 'BR22AB1234'. Spaces, dots and hyphens are not part of the number."""
    return re.sub(r"[\s.\-/]", "", (value or "").upper())


def _name_key(value: str) -> str:
    return " ".join((value or "").lower().split())


def _duplicate(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="duplicate", status_code=409, fields={field: [message]})


def _apply(instance, data: dict) -> dict:
    changes = {}
    for key, value in data.items():
        value = value.strip() if isinstance(value, str) else value
        old = getattr(instance, key, None)
        if instance.pk is None or old != value:
            changes[key] = getattr(value, "pk", value if value is None else str(value))
        setattr(instance, key, value)
    return changes


@transaction.atomic
def save_transporter(actor, data: dict, instance: Transporter | None = None) -> Transporter:
    transporter = instance or Transporter(created_by=actor)
    if instance is not None:
        transporter = Transporter.objects.select_for_update().get(pk=instance.pk)
    changes = _apply(transporter, data)
    transporter.name = " ".join(transporter.name.split())
    transporter.name_key = _name_key(transporter.name)
    others = Transporter.objects.exclude(pk=transporter.pk) if transporter.pk else Transporter.objects.all()
    if transporter.mobile and others.filter(mobile=transporter.mobile, is_active=True).exists():
        raise _duplicate("mobile", "Another active transporter has this mobile number.")
    if others.filter(name_key=transporter.name_key, mobile=transporter.mobile, is_active=True).exists():
        raise _duplicate("name", "This transporter already exists.")
    if (
        instance is not None
        and "is_active" in changes
        and not transporter.is_active
        and transporter.deliveries.filter(status__in=OPEN_DELIVERY_STATUSES).exists()
    ):
        raise ServiceError(
            "This transporter has deliveries that are still open.", code="has_open_deliveries", status_code=409
        )
    transporter.updated_by = actor
    transporter.save()
    if changes:
        audit.record(
            AuditAction.MASTER_UPDATED if instance else AuditAction.MASTER_CREATED,
            actor=actor,
            entity=transporter,
            changes={"type": "transporter", **changes},
        )
    return transporter


@transaction.atomic
def save_vehicle(actor, data: dict, instance: Vehicle | None = None) -> Vehicle:
    vehicle = instance or Vehicle(created_by=actor)
    if instance is not None:
        vehicle = Vehicle.objects.select_for_update().get(pk=instance.pk)
    if "registration_number" in data:
        data = {**data, "registration_number": normalize_registration(data["registration_number"])}
        if not REGISTRATION_RE.match(data["registration_number"]):
            message = "Enter the registration number with 4 to 15 letters and digits, for example BR22AB1234."
            raise ServiceError(message, code="validation_error", fields={"registration_number": [message]})
    transporter = data.get("transporter", vehicle.transporter if vehicle.pk else None)
    if transporter is not None and not transporter.is_active and (instance is None or "transporter" in data):
        raise ServiceError(
            "This transporter is no longer active.",
            code="validation_error",
            fields={"transporter": ["This transporter is no longer active."]},
        )
    changes = _apply(vehicle, data)
    others = Vehicle.objects.exclude(pk=vehicle.pk) if vehicle.pk else Vehicle.objects.all()
    if others.filter(registration_number=vehicle.registration_number).exists():
        raise _duplicate("registration_number", f"Vehicle {vehicle.registration_number} is already registered.")
    if (
        instance is not None
        and "is_active" in changes
        and not vehicle.is_active
        and vehicle.deliveries.filter(status__in=OPEN_DELIVERY_STATUSES).exists()
    ):
        raise ServiceError(
            "This vehicle has a delivery that is still open.", code="has_open_deliveries", status_code=409
        )
    vehicle.updated_by = actor
    try:
        with transaction.atomic():
            vehicle.save()
    except IntegrityError as exc:
        raise _duplicate(
            "registration_number", f"Vehicle {vehicle.registration_number} is already registered."
        ) from exc
    if changes:
        audit.record(
            AuditAction.MASTER_UPDATED if instance else AuditAction.MASTER_CREATED,
            actor=actor,
            entity=vehicle,
            changes={"type": "vehicle", **changes},
        )
    return vehicle
