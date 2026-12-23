"""Weighments: capture gross and tare (from the weighbridge or entered manually), confirm, void,
correct with approval, and print the slip.

Every step runs in one transaction with the delivery and weighment rows locked. A device reading
can back only one capture; a delivery has only one live weighment.
"""

import logging
from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts.constants import Perm
from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.services.numbering import next_in_sequence
from apps.notifications.services import notify
from apps.notifications.sms import send_sms
from apps.procurement.models import CaneDelivery, DeliveryEventType, DeliveryStatus
from apps.procurement.models import WeighmentStatus as DeliveryWeighment
from apps.procurement.services.deliveries import check_farmer_can_supply, check_season_active, record_event

from ..models import (
    CorrectionField,
    CorrectionStatus,
    DeviceReading,
    WeighbridgeDevice,
    Weighment,
    WeighmentEvent,
    WeighmentStatus,
    WeightCorrection,
    WeightSource,
)

logger = logging.getLogger("sugarcane.weighbridge")
KG = Decimal("0.001")


def _error(message: str, field: str | None = None, code: str = "validation_error", status_code: int = 400):
    return ServiceError(message, code=code, status_code=status_code, fields={field: [message]} if field else None)


def _conflict(message: str, code: str = "invalid_status", field: str | None = None):
    return _error(message, field, code, 409)


def _actor_label(actor) -> str:
    return f"{actor.full_name} ({actor.role.name})" if getattr(actor, "pk", None) else "System"


def _event(weighment: Weighment, event: str, label: str, actor, remarks: str = "", details: dict | None = None):
    WeighmentEvent.objects.create(
        weighment=weighment,
        event=event,
        label=label,
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=_actor_label(actor),
        remarks=(remarks or "")[:500],
        details=details or {},
    )


def _kg(value: Decimal) -> str:
    return f"{value.normalize():f}"


def _quintals(kg: Decimal) -> str:
    return f"{(kg / 100).quantize(Decimal('0.01'))}"


def next_slip_number(season) -> str:
    while True:
        number = f"WS-{season.code}-{next_in_sequence(f'weighment-{season.pk}'):06d}"
        if not Weighment.objects.filter(slip_number=number).exists():
            return number


# --------------------------------------------------------------------------- capturing one weight
def _resolve_weight(actor, data: dict, what: str) -> dict:
    """Check one captured weight and return the fields to store. ``data`` holds ``device`` and either
    ``reading`` (from the weighbridge) or ``weight_kg`` + ``notes`` (manual entry)."""
    device: WeighbridgeDevice = WeighbridgeDevice.objects.select_for_update().get(pk=data["device"].pk)
    if not device.is_active:
        raise _error(f"Weighbridge {device.code} is not in use.", "device")
    source = data["source"]
    notes = (data.get("notes") or "").strip()
    if source == WeightSource.MANUAL:
        if not actor.has_app_permission(Perm.WEIGHBRIDGE_MANUAL):
            raise ServiceError("You cannot enter weights manually.", code="permission_denied", status_code=403)
        if len(notes) < 5:
            raise _error("Say why the weight is entered by hand (for example: indicator not responding).", "notes")
        weight = Decimal(data["weight_kg"]).quantize(KG)
        reading = None
    elif source == WeightSource.DEVICE:
        reading_id = data.get("reading")
        if not reading_id:
            raise _error("Capture the weight shown by the weighbridge.", "reading")
        reading = DeviceReading.objects.select_for_update().filter(reading_id=reading_id).first()
        if reading is None or reading.device_id != device.pk:
            raise _error("This reading did not come from the chosen weighbridge.", "reading")
        if not reading.is_valid:
            raise _error(f"The reading is not valid: {reading.invalid_reason}", "reading")
        if not reading.is_stable:
            raise _error("The weight is not stable yet. Wait for the reading to settle.", "reading")
        if timezone.now() - reading.received_at > timedelta(seconds=device.max_reading_age_seconds):
            raise _conflict("The reading is too old. Capture the current weight again.", "stale_reading", "reading")
        if (
            Weighment.objects.filter(gross_reading=reading).exists()
            or Weighment.objects.filter(tare_reading=reading).exists()
        ):
            raise _conflict("This reading has already been used for a weighment.", "duplicate_reading", "reading")
        weight = reading.weight_kg
    else:
        raise _error("Choose how the weight was taken.", "source")
    if weight <= 0:
        raise _error("The weight must be more than zero.", "weight_kg")
    if weight > device.capacity_kg:
        raise _error(f"The weight is above the capacity of {device.code} ({_kg(device.capacity_kg)} kg).", "weight_kg")
    if weight < device.min_weight_kg:
        raise _error(f"The weight is below the minimum of {device.code} ({_kg(device.min_weight_kg)} kg).", "weight_kg")
    return {
        "kg": weight,
        "at": timezone.now(),
        "source": source,
        "device": device,
        "reading": reading,
        "operator": actor,
        "notes": notes[:500],
    }


def _apply(weighment: Weighment, prefix: str, captured: dict) -> None:
    for key, value in captured.items():
        setattr(weighment, f"{prefix}_{key}", value)


def _lock_delivery(delivery: CaneDelivery) -> CaneDelivery:
    return CaneDelivery.objects.select_for_update().select_related("season", "farmer", "vehicle").get(pk=delivery.pk)


def _lock(weighment: Weighment) -> Weighment:
    return Weighment.objects.select_for_update().select_related("delivery", "season").get(pk=weighment.pk)


# --------------------------------------------------------------------------- workflow
@transaction.atomic
def capture_gross(actor, delivery: CaneDelivery, data: dict) -> Weighment:
    """Step 1: the loaded vehicle is on the weighbridge."""
    delivery = _lock_delivery(delivery)
    if delivery.status != DeliveryStatus.ARRIVED:
        raise _conflict(f"Only a delivery that has arrived can be weighed ({delivery.get_status_display().lower()}).")
    if delivery.weighment_status != DeliveryWeighment.PENDING:
        raise _conflict("This delivery is already being weighed or has been weighed.", "duplicate_weighment")
    check_season_active(delivery.season)
    check_farmer_can_supply(delivery.farmer)
    if delivery.vehicle_id is None:
        raise _conflict("The delivery has no vehicle.")
    captured = _resolve_weight(actor, data, "gross")
    weighment = Weighment(
        slip_number=next_slip_number(delivery.season),
        delivery=delivery,
        active_key=delivery.pk,
        season=delivery.season,
        farmer=delivery.farmer,
        vehicle_number=delivery.vehicle.registration_number,
        status=WeighmentStatus.IN_PROGRESS,
        created_by=actor,
        updated_by=actor,
    )
    _apply(weighment, "gross", captured)
    weighment.effective_gross_kg = captured["kg"]
    try:
        with transaction.atomic():
            weighment.save()
    except IntegrityError as exc:
        raise _conflict(
            "This delivery or reading is already used by another weighment.", "duplicate_weighment"
        ) from exc
    delivery.weighment_status = DeliveryWeighment.IN_PROGRESS
    delivery.updated_by = actor
    delivery.save(update_fields=["weighment_status", "updated_by", "updated_at"])
    details = {"gross_kg": str(captured["kg"]), "source": captured["source"], "device": captured["device"].code}
    _event(weighment, "GROSS", "Gross weight captured", actor, captured["notes"], details)
    record_event(
        delivery, DeliveryEventType.WEIGHMENT_STARTED, actor, details={**details, "slip": weighment.slip_number}
    )
    audit.record(
        AuditAction.WEIGHMENT_GROSS,
        actor=actor,
        entity=weighment,
        changes={**details, "delivery": delivery.delivery_number},
    )
    return weighment


@transaction.atomic
def capture_tare(actor, weighment: Weighment, data: dict) -> Weighment:
    """Step 2: the vehicle comes back empty after unloading."""
    weighment = _lock(weighment)
    if weighment.status != WeighmentStatus.IN_PROGRESS:
        raise _conflict(f"A {weighment.get_status_display().lower()} weighment cannot take a tare weight.")
    if weighment.tare_kg is not None:
        raise _conflict("The tare weight is already captured. Void the weighment to weigh again.", "duplicate_tare")
    captured = _resolve_weight(actor, data, "tare")
    if captured["reading"] is not None and captured["reading"].pk == weighment.gross_reading_id:
        raise _conflict("The tare cannot use the same reading as the gross.", "duplicate_reading", "reading")
    if captured["kg"] >= weighment.gross_kg:
        raise _error(
            f"The tare ({_kg(captured['kg'])} kg) must be less than the gross ({_kg(weighment.gross_kg)} kg). "
            "Check that the vehicle has unloaded.",
            "weight_kg",
        )
    _apply(weighment, "tare", captured)
    weighment.effective_tare_kg = captured["kg"]
    weighment.net_kg = weighment.effective_gross_kg - weighment.effective_tare_kg
    weighment.updated_by = actor
    try:
        with transaction.atomic():
            weighment.save()
    except IntegrityError as exc:
        raise _conflict("This reading has already been used for a weighment.", "duplicate_reading", "reading") from exc
    details = {"tare_kg": str(captured["kg"]), "net_kg": str(weighment.net_kg), "source": captured["source"]}
    _event(weighment, "TARE", "Tare weight captured", actor, captured["notes"], details)
    audit.record(AuditAction.WEIGHMENT_TARE, actor=actor, entity=weighment, changes=details)
    return weighment


@transaction.atomic
def confirm(actor, weighment: Weighment, remarks: str = "") -> Weighment:
    """Step 3: the operator has checked the weights; the delivery is accepted with the net weight."""
    weighment = _lock(weighment)
    if weighment.status != WeighmentStatus.IN_PROGRESS:
        raise _conflict(f"A {weighment.get_status_display().lower()} weighment cannot be confirmed.")
    if weighment.tare_kg is None:
        raise _conflict("Capture the tare weight before confirming.")
    delivery = _lock_delivery(weighment.delivery)
    now = timezone.now()
    weighment.status = WeighmentStatus.COMPLETED
    weighment.confirmed_by = actor
    weighment.confirmed_at = now
    weighment.confirmed_on = timezone.localdate(now)
    weighment.updated_by = actor
    weighment.save()
    delivery.status = DeliveryStatus.ACCEPTED
    delivery.weighment_status = DeliveryWeighment.COMPLETED
    delivery.accepted_weight_kg = weighment.net_kg
    delivery.accepted_at = now
    delivery.open_vehicle_key = None  # the vehicle is free for its next load
    delivery.updated_by = actor
    delivery.save()
    _event(weighment, "CONFIRMED", "Weighment confirmed", actor, remarks, {"net_kg": str(weighment.net_kg)})
    record_event(
        delivery,
        DeliveryEventType.ACCEPTED,
        actor,
        from_status=DeliveryStatus.ARRIVED,
        to_status=DeliveryStatus.ACCEPTED,
        remarks=remarks,
        details={"net_kg": str(weighment.net_kg), "slip": weighment.slip_number},
    )
    audit.record(
        AuditAction.WEIGHMENT_CONFIRMED,
        actor=actor,
        entity=weighment,
        changes={"delivery": delivery.delivery_number, "net_kg": str(weighment.net_kg)},
    )
    transaction.on_commit(lambda: _tell_farmer(delivery.pk, weighment.pk))
    return weighment


def _tell_farmer(delivery_id: int, weighment_id: int) -> None:
    """In-app notice and SMS to the farmer. A messaging failure never undoes the weighment."""
    try:
        weighment = Weighment.objects.select_related("farmer__user", "delivery").get(pk=weighment_id)
        farmer = weighment.farmer
        text = (
            f"SugarCane Connect: delivery {weighment.delivery.delivery_number} weighed. "
            f"Net {_quintals(weighment.net_kg)} qtl (slip {weighment.slip_number})."
        )
        if farmer.user_id:
            notify(farmer.user, "Cane delivery weighed", text, link="/farmer/cane")
        send_sms(farmer.mobile, text, purpose="WEIGHMENT")
    except Exception:
        logger.exception("Could not notify the farmer about delivery %s", delivery_id)


@transaction.atomic
def void(actor, weighment: Weighment, reason: str) -> Weighment:
    """Cancel an unfinished weighment (wrong vehicle, faulty reading…). The delivery can be weighed again."""
    weighment = _lock(weighment)
    if weighment.status != WeighmentStatus.IN_PROGRESS:
        raise _conflict("Only a weighment in progress can be voided. Completed weights are changed by correction.")
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise _error("Give a reason for voiding the weighment.", "reason")
    delivery = _lock_delivery(weighment.delivery)
    weighment.status = WeighmentStatus.VOIDED
    weighment.active_key = None
    weighment.voided_by = actor
    weighment.voided_at = timezone.now()
    weighment.void_reason = reason[:500]
    weighment.updated_by = actor
    weighment.save()
    delivery.weighment_status = DeliveryWeighment.PENDING
    delivery.updated_by = actor
    delivery.save(update_fields=["weighment_status", "updated_by", "updated_at"])
    _event(weighment, "VOIDED", "Weighment voided", actor, reason)
    record_event(
        delivery, DeliveryEventType.WEIGHMENT_VOIDED, actor, remarks=reason, details={"slip": weighment.slip_number}
    )
    audit.record(AuditAction.WEIGHMENT_VOIDED, actor=actor, entity=weighment, changes={"reason": reason})
    return weighment


@transaction.atomic
def print_slip(actor, weighment: Weighment) -> Weighment:
    weighment = _lock(weighment)
    if weighment.status != WeighmentStatus.COMPLETED:
        raise _conflict("The slip is available once the weighment is confirmed.")
    weighment.slip_print_count += 1
    weighment.save(update_fields=["slip_print_count", "updated_at"])
    _event(weighment, "PRINTED", "Slip printed", actor, details={"copy": weighment.slip_print_count})
    audit.record(
        AuditAction.WEIGHMENT_SLIP_PRINTED, actor=actor, entity=weighment, changes={"copy": weighment.slip_print_count}
    )
    return weighment


# --------------------------------------------------------------------------- corrections
def _effective(weighment: Weighment, field: str) -> Decimal:
    return weighment.effective_gross_kg if field == CorrectionField.GROSS else weighment.effective_tare_kg


def _net_after(weighment: Weighment, field: str, value: Decimal) -> Decimal:
    gross = value if field == CorrectionField.GROSS else weighment.effective_gross_kg
    tare = value if field == CorrectionField.TARE else weighment.effective_tare_kg
    return gross - tare


@transaction.atomic
def request_correction(actor, weighment: Weighment, field: str, corrected_kg: Decimal, reason: str) -> WeightCorrection:
    weighment = _lock(weighment)
    if weighment.status != WeighmentStatus.COMPLETED:
        raise _conflict("Corrections are for confirmed weighments. Void an unfinished weighment instead.")
    reason = (reason or "").strip()
    if len(reason) < 10:
        raise _error(
            "Explain the correction (at least 10 characters), for example the indicator fault found.", "reason"
        )
    corrected_kg = Decimal(corrected_kg).quantize(KG)
    current = _effective(weighment, field)
    if corrected_kg == current:
        raise _error("The corrected weight is the same as the current one.", "corrected_kg")
    if corrected_kg <= 0 or _net_after(weighment, field, corrected_kg) <= 0:
        raise _error("With this value the net weight would not be positive.", "corrected_kg")
    correction = WeightCorrection(
        weighment=weighment,
        field=field,
        current_kg=current,
        corrected_kg=corrected_kg,
        reason=reason[:500],
        pending_key=f"{weighment.pk}:{field}",
        requested_by=actor,
    )
    try:
        with transaction.atomic():
            correction.save()
    except IntegrityError as exc:
        raise _conflict(
            f"A correction of the {CorrectionField(field).label.lower()} is already waiting for approval.",
            "duplicate_correction",
        ) from exc
    details = {"field": field, "from": str(current), "to": str(corrected_kg)}
    _event(weighment, "CORRECTION_REQUESTED", "Correction requested", actor, reason, details)
    audit.record(AuditAction.CORRECTION_REQUESTED, actor=actor, entity=weighment, changes={**details, "reason": reason})
    return correction


def _lock_correction(correction: WeightCorrection) -> WeightCorrection:
    correction = WeightCorrection.objects.select_for_update().get(pk=correction.pk)
    if correction.status != CorrectionStatus.PENDING:
        raise _conflict("This correction has already been decided.")
    return correction


@transaction.atomic
def approve_correction(actor, correction: WeightCorrection, remarks: str = "") -> WeightCorrection:
    correction = _lock_correction(correction)
    if correction.requested_by_id == actor.pk:
        raise ServiceError(
            "A correction must be approved by someone other than the person who requested it.",
            code="same_person",
            status_code=403,
        )
    weighment = _lock(correction.weighment)
    previous = _effective(weighment, correction.field)
    net = _net_after(weighment, correction.field, correction.corrected_kg)
    if net <= 0:
        raise _conflict("After the other approved corrections this value would make the net weight zero or negative.")
    if correction.field == CorrectionField.GROSS:
        weighment.effective_gross_kg = correction.corrected_kg
    else:
        weighment.effective_tare_kg = correction.corrected_kg
    old_net = weighment.net_kg
    weighment.net_kg = net
    weighment.updated_by = actor
    weighment.save()
    delivery = _lock_delivery(weighment.delivery)
    delivery.accepted_weight_kg = net
    delivery.updated_by = actor
    delivery.save(update_fields=["accepted_weight_kg", "updated_by", "updated_at"])
    correction.status = CorrectionStatus.APPROVED
    correction.pending_key = None
    correction.decided_by = actor
    correction.decided_at = timezone.now()
    correction.decision_remarks = (remarks or "").strip()[:500]
    correction.save()
    details = {
        "field": correction.field,
        "from": str(previous),
        "to": str(correction.corrected_kg),
        "net_from": str(old_net),
        "net_to": str(net),
        "requested_by": correction.requested_by.full_name,
    }
    _event(weighment, "CORRECTED", "Correction approved", actor, correction.reason, details)
    record_event(delivery, DeliveryEventType.WEIGHT_CORRECTED, actor, remarks=correction.reason, details=details)
    audit.record(AuditAction.CORRECTION_APPROVED, actor=actor, entity=weighment, changes=details)
    return correction


@transaction.atomic
def reject_correction(actor, correction: WeightCorrection, remarks: str) -> WeightCorrection:
    correction = _lock_correction(correction)
    remarks = (remarks or "").strip()
    if len(remarks) < 5:
        raise _error("Say why the correction is rejected.", "remarks")
    correction.status = CorrectionStatus.REJECTED
    correction.pending_key = None
    correction.decided_by = actor
    correction.decided_at = timezone.now()
    correction.decision_remarks = remarks[:500]
    correction.save()
    _event(
        correction.weighment, "CORRECTION_REJECTED", "Correction rejected", actor, remarks, {"field": correction.field}
    )
    audit.record(
        AuditAction.CORRECTION_REJECTED,
        actor=actor,
        entity=correction.weighment,
        changes={"field": correction.field, "remarks": remarks},
    )
    return correction
