"""Creating and changing talukas and villages (states and districts are fixed reference data)."""

from django.db import IntegrityError, transaction

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from .models import Taluka, Village


def _duplicate(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="duplicate", status_code=409, fields={field: [message]})


def _exists(model, parent_field: str, parent_id: int, name: str, exclude_pk=None) -> bool:
    qs = model.objects.filter(**{parent_field: parent_id, "name__iexact": name.strip()})
    if exclude_pk:
        qs = qs.exclude(pk=exclude_pk)
    return qs.exists()


def save_taluka(actor, data: dict, instance: Taluka | None = None) -> Taluka:
    district = data.get("district", getattr(instance, "district", None))
    name = data.get("name", getattr(instance, "name", "")).strip()
    if _exists(Taluka, "district_id", district.pk, name, exclude_pk=getattr(instance, "pk", None)):
        raise _duplicate("name", f"{district.name} already has a taluka named {name}.")
    taluka = instance or Taluka(created_by=actor)
    for key, value in data.items():
        setattr(taluka, key, value.strip() if isinstance(value, str) else value)
    try:
        with transaction.atomic():
            taluka.save()
    except IntegrityError as exc:
        raise _duplicate("name", f"{district.name} already has a taluka named {name}.") from exc
    audit.record(
        AuditAction.LOCATION_UPDATED if instance else AuditAction.LOCATION_CREATED,
        actor=actor,
        entity=taluka,
        changes={"type": "taluka", "name": taluka.name, "district": district.name, "is_active": taluka.is_active},
    )
    return taluka


def save_village(actor, data: dict, instance: Village | None = None) -> Village:
    taluka = data.get("taluka", getattr(instance, "taluka", None))
    name = data.get("name", getattr(instance, "name", "")).strip()
    if _exists(Village, "taluka_id", taluka.pk, name, exclude_pk=getattr(instance, "pk", None)):
        raise _duplicate("name", f"{taluka.name} taluka already has a village named {name}.")
    village = instance or Village(created_by=actor)
    for key, value in data.items():
        setattr(village, key, value.strip() if isinstance(value, str) else value)
    try:
        with transaction.atomic():
            village.save()
    except IntegrityError as exc:
        raise _duplicate("name", f"{taluka.name} taluka already has a village named {name}.") from exc
    audit.record(
        AuditAction.LOCATION_UPDATED if instance else AuditAction.LOCATION_CREATED,
        actor=actor,
        entity=village,
        changes={"type": "village", "name": village.name, "taluka": taluka.name, "pincode": village.pincode},
    )
    return village
