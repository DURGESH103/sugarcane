"""Cane deliveries: register, assign a vehicle, record arrival, reject, cancel and print the receipt.

Every change runs in one transaction with the delivery row locked, and is written to the delivery
timeline and the audit log. Duplicate submissions are stopped three ways: a client request id per
form submission, slip numbers unique within a season, and one open delivery per vehicle.
"""

from datetime import date, datetime, timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer, FarmerStatus
from apps.farmers.services.numbering import next_in_sequence
from apps.land.models import CaneVariety, CropRegistration
from apps.land.services.crops import mark_harvesting_on_arrival
from apps.notifications import events
from apps.notifications.models import NotificationEvent
from apps.seasons.models import Season, SeasonStatus

from ..models import (
    OPEN_DELIVERY_STATUSES,
    CaneDelivery,
    DeliveryEvent,
    DeliveryEventType,
    DeliveryStatus,
    Transporter,
    Vehicle,
    WeighmentStatus,
)

#: Small allowance for clock differences between the user's device and the server.
CLOCK_SKEW = timedelta(minutes=5)


def _error(message: str, field: str | None = None, code: str = "validation_error", status_code: int = 400):
    return ServiceError(message, code=code, status_code=status_code, fields={field: [message]} if field else None)


def _conflict(message: str, code: str = "invalid_status", field: str | None = None) -> ServiceError:
    return _error(message, field, code, 409)


def _actor_label(actor) -> str:
    if actor is None or not getattr(actor, "pk", None):
        return "System"
    return f"{actor.full_name} ({actor.role.name})"


def _event(delivery, event, actor, *, from_status="", to_status="", remarks="", details=None) -> None:
    DeliveryEvent.objects.create(
        delivery=delivery,
        event=event,
        from_status=from_status,
        to_status=to_status,
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=_actor_label(actor),
        remarks=(remarks or "")[:500],
        details=details or {},
    )


def record_event(delivery, event, actor, **kwargs) -> None:
    """Public form of ``_event`` for other modules (the weighbridge) that change a delivery."""
    _event(delivery, event, actor, **kwargs)


def check_season_active(season: Season) -> None:
    _check_season(season)


def _require_reason(reason: str, what: str) -> str:
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise _error(f"Give a reason for {what}.", "reason")
    return reason[:500]


# --------------------------------------------------------------------------- checks
def check_farmer_can_supply(farmer: Farmer) -> None:
    """Only approved farmers can supply cane."""
    if farmer.status != FarmerStatus.APPROVED:
        detail = f" Reason: {farmer.status_reason}" if farmer.status_reason else ""
        raise _conflict(
            f"{farmer.full_name} is {farmer.get_status_display().lower()}, so cane cannot be accepted from them.{detail}",
            "farmer_not_approved",
            "farmer",
        )


def _check_season(season: Season) -> None:
    if season.status != SeasonStatus.ACTIVE:
        raise _conflict(
            f"Season {season.name} is {season.get_status_display().lower()}. Deliveries need the active season.",
            "season_not_active",
            "season",
        )


def _check_crop(crop: CropRegistration, farmer: Farmer, season: Season) -> None:
    if crop.farmer_id != farmer.pk:
        raise _error("This crop belongs to another farmer.", "crop")
    if crop.season_id != season.pk:
        raise _error(f"This crop is registered for season {crop.season.name}, not {season.name}.", "crop")
    if not crop.is_open:
        raise _conflict(
            f"Crop {crop.registration_number} is {crop.get_status_display().lower()}; cane cannot be supplied from it.",
            "crop_closed",
            "crop",
        )


def _check_variety(variety: CaneVariety, crop: CropRegistration | None) -> None:
    if crop is not None and crop.variety_id != variety.pk:
        raise _error(f"Crop {crop.registration_number} is registered as {crop.variety.code}.", "variety")
    if crop is None and not variety.is_active:
        raise _error(f"The variety {variety.code} is no longer in use.", "variety")


def _check_vehicle_free(vehicle: Vehicle, delivery_pk: int | None = None) -> None:
    if not vehicle.is_active:
        raise _error(f"Vehicle {vehicle.registration_number} is no longer in use.", "vehicle")
    busy = (
        CaneDelivery.objects.filter(vehicle=vehicle, status__in=OPEN_DELIVERY_STATUSES)
        .exclude(pk=delivery_pk)
        .only("delivery_number", "status")
        .first()
    )
    if busy is not None:
        raise _conflict(
            f"Vehicle {vehicle.registration_number} already carries delivery {busy.delivery_number} "
            f"({busy.get_status_display().lower()}). Close that delivery first.",
            "vehicle_busy",
            "vehicle",
        )


def _slip_key(season: Season, slip: str) -> str | None:
    slip = (slip or "").strip().upper()
    return f"{season.pk}:{slip}" if slip else None


def _check_slip(season: Season, slip_key: str | None, delivery_pk: int | None = None) -> None:
    if slip_key and CaneDelivery.objects.filter(slip_key=slip_key).exclude(pk=delivery_pk).exists():
        raise _conflict(
            f"Slip number {slip_key.split(':', 1)[1]} is already used in season {season.name}.",
            "duplicate_slip",
            "slip_number",
        )


def _check_delivery_date(value: date, season: Season, field: str = "delivery_date") -> None:
    if value > timezone.localdate():
        raise _error("The delivery date cannot be in the future.", field)
    if value < season.start_date:
        raise _error(f"The date is before season {season.name} started ({season.start_date}).", field)


def next_delivery_number(season: Season) -> str:
    while True:
        number = f"DL-{season.code}-{next_in_sequence(f'delivery-{season.pk}'):06d}"
        if not CaneDelivery.objects.filter(delivery_number=number).exists():
            return number


def _integrity_conflict(exc: IntegrityError) -> ServiceError:
    text = str(exc).lower()
    if "slip_key" in text:
        return _conflict("This slip number is already used in this season.", "duplicate_slip", "slip_number")
    if "open_vehicle_key" in text:
        return _conflict("This vehicle already carries an open delivery.", "vehicle_busy", "vehicle")
    return _conflict("The delivery could not be saved because of a conflicting record. Try again.", "conflict")


# --------------------------------------------------------------------------- create
def create_delivery(actor, data: dict, client_request_id=None) -> tuple[CaneDelivery, bool]:
    """Register a delivery. Returns ``(delivery, created)``; a repeated submission with the same
    ``client_request_id`` returns the delivery it already created."""
    if client_request_id:
        existing = CaneDelivery.objects.filter(client_request_id=client_request_id).first()
        if existing is not None:
            return _replayed(existing, actor), False
    try:
        return _create(actor, data, client_request_id), True
    except IntegrityError as exc:
        if client_request_id:
            existing = CaneDelivery.objects.filter(client_request_id=client_request_id).first()
            if existing is not None:  # the same form was submitted twice at the same moment
                return _replayed(existing, actor), False
        raise _integrity_conflict(exc) from exc


def _replayed(delivery: CaneDelivery, actor) -> CaneDelivery:
    if delivery.created_by_id != getattr(actor, "pk", None):
        raise _conflict("This request id was already used for another delivery.", "duplicate_request")
    return delivery


@transaction.atomic
def _create(actor, data: dict, client_request_id) -> CaneDelivery:
    season = data.get("season") or Season.objects.filter(status=SeasonStatus.ACTIVE).first()
    if season is None:
        raise _conflict("No season is active. Ask a manager to open the season first.", "season_not_active", "season")
    season = Season.objects.select_for_update().get(pk=season.pk)  # closing a season waits for us
    _check_season(season)
    farmer = Farmer.objects.select_for_update().get(pk=data["farmer"].pk)
    check_farmer_can_supply(farmer)

    crop = data.get("crop")
    if crop is not None:
        crop = CropRegistration.objects.select_related("season", "variety").get(pk=crop.pk)
        _check_crop(crop, farmer, season)
    variety = data.get("variety") or (crop.variety if crop else None)
    if variety is None:
        raise _error("Choose the cane variety.", "variety")
    _check_variety(variety, crop)

    vehicle = data.get("vehicle")
    if vehicle is not None:
        vehicle = Vehicle.objects.select_for_update().select_related("transporter").get(pk=vehicle.pk)
        _check_vehicle_free(vehicle)
    transporter = _transporter_for(data.get("transporter"), vehicle)

    slip_number = (data.get("slip_number") or "").strip().upper()
    slip_key = _slip_key(season, slip_number)
    _check_slip(season, slip_key)
    delivery_date = data.get("delivery_date") or timezone.localdate()
    _check_delivery_date(delivery_date, season)

    delivery = CaneDelivery(
        delivery_number=next_delivery_number(season),
        season=season,
        farmer=farmer,
        crop=crop,
        variety=variety,
        vehicle=vehicle,
        transporter=transporter,
        driver_name=" ".join((data.get("driver_name") or "").split()),
        driver_mobile=data.get("driver_mobile") or "",
        slip_number=slip_number,
        slip_key=slip_key,
        delivery_date=delivery_date,
        status=DeliveryStatus.REGISTERED,
        weighment_status=WeighmentStatus.PENDING,
        remarks=(data.get("remarks") or "").strip(),
        open_vehicle_key=vehicle.pk if vehicle else None,
        client_request_id=client_request_id,
        created_by=actor,
        updated_by=actor,
    )
    with transaction.atomic():
        delivery.save()
    _event(
        delivery,
        DeliveryEventType.CREATED,
        actor,
        to_status=DeliveryStatus.REGISTERED,
        details={"vehicle": vehicle.registration_number if vehicle else None, "slip_number": slip_number},
    )
    audit.record(
        AuditAction.DELIVERY_CREATED,
        actor=actor,
        entity=delivery,
        changes={
            "farmer": farmer.farmer_code,
            "season": season.name,
            "crop": crop.registration_number if crop else None,
            "variety": variety.code,
            "vehicle": vehicle.registration_number if vehicle else None,
            "slip_number": slip_number,
        },
    )
    if data.get("record_arrival"):
        delivery = _arrive(actor, delivery, data.get("arrived_at"), "")
    text = f"cane delivery {delivery.delivery_number} of {delivery.delivery_date:%d-%m-%Y} is recorded" + (
        f" for vehicle {vehicle.registration_number}." if vehicle else "."
    )
    events.emit(
        NotificationEvent.DELIVERY_RECORDED,
        events.Message(
            title="Cane delivery recorded",
            body=text[0].upper() + text[1:],
            sms=text,
            values=[delivery.delivery_number, f"{delivery.delivery_date:%d-%m-%Y}"],
        ),
        [events.farmer_recipient(farmer, link=f"/farmer/cane/deliveries/{delivery.pk}")],
    )
    return delivery


def _transporter_for(transporter: Transporter | None, vehicle: Vehicle | None) -> Transporter | None:
    if transporter is not None:
        if not transporter.is_active:
            raise _error("This transporter is no longer active.", "transporter")
        return transporter
    return vehicle.transporter if vehicle is not None else None


# --------------------------------------------------------------------------- changes
def _lock(delivery: CaneDelivery) -> CaneDelivery:
    return (
        CaneDelivery.objects.select_for_update()
        .select_related("season", "farmer", "crop__season", "crop__variety", "variety", "vehicle")
        .get(pk=delivery.pk)
    )


def _ensure_open(delivery: CaneDelivery, action: str) -> None:
    if not delivery.is_open:
        raise _conflict(f"A {delivery.get_status_display().lower()} delivery cannot be {action}.")


UPDATABLE_FIELDS = ("crop", "variety", "driver_name", "driver_mobile", "slip_number", "delivery_date", "remarks")


@transaction.atomic
def update_delivery(actor, delivery: CaneDelivery, data: dict) -> CaneDelivery:
    delivery = _lock(delivery)
    _ensure_open(delivery, "changed")
    if delivery.weighment_status != WeighmentStatus.PENDING:
        raise _conflict("Weighment has started, so the delivery details can no longer change.")
    changes = {}
    for key in UPDATABLE_FIELDS:
        if key not in data:
            continue
        value = data[key]
        if key in ("slip_number",):
            value = (value or "").strip().upper()
        elif key == "driver_name":
            value = " ".join((value or "").split())
        elif isinstance(value, str):
            value = value.strip()
        if getattr(delivery, key) != value:
            old = getattr(delivery, key)
            changes[key] = {
                "from": getattr(old, "pk", None if old is None else str(old)),
                "to": getattr(value, "pk", None if value is None else str(value)),
            }
            setattr(delivery, key, value)
    if not changes:
        return delivery
    if "delivery_date" in changes:
        if delivery.status != DeliveryStatus.REGISTERED:
            raise _error("The date of an arrived delivery comes from its arrival time.", "delivery_date")
        _check_delivery_date(delivery.delivery_date, delivery.season)
    if "crop" in changes or "variety" in changes:
        crop = delivery.crop
        if crop is not None:
            crop = CropRegistration.objects.select_related("season", "variety").get(pk=crop.pk)
            _check_crop(crop, delivery.farmer, delivery.season)
            if "variety" not in data:
                delivery.variety = crop.variety
        _check_variety(delivery.variety, crop)
    if "slip_number" in changes:
        delivery.slip_key = _slip_key(delivery.season, delivery.slip_number)
        _check_slip(delivery.season, delivery.slip_key, delivery.pk)
    delivery.updated_by = actor
    try:
        with transaction.atomic():
            delivery.save()
    except IntegrityError as exc:
        raise _integrity_conflict(exc) from exc
    _event(delivery, DeliveryEventType.UPDATED, actor, details=changes)
    audit.record(AuditAction.DELIVERY_UPDATED, actor=actor, entity=delivery, changes=changes)
    return delivery


@transaction.atomic
def assign_vehicle(actor, delivery: CaneDelivery, data: dict) -> CaneDelivery:
    delivery = _lock(delivery)
    _ensure_open(delivery, "given another vehicle")
    if delivery.weighment_status != WeighmentStatus.PENDING:
        raise _conflict("Weighment has started, so the vehicle can no longer change.")
    vehicle = Vehicle.objects.select_for_update().select_related("transporter").get(pk=data["vehicle"].pk)
    _check_vehicle_free(vehicle, delivery.pk)
    previous = delivery.vehicle.registration_number if delivery.vehicle else None
    delivery.vehicle = vehicle
    delivery.transporter = _transporter_for(data.get("transporter"), vehicle)
    if "driver_name" in data:
        delivery.driver_name = " ".join((data.get("driver_name") or "").split())
    if "driver_mobile" in data:
        delivery.driver_mobile = data.get("driver_mobile") or ""
    delivery.open_vehicle_key = vehicle.pk
    delivery.updated_by = actor
    try:
        with transaction.atomic():
            delivery.save()
    except IntegrityError as exc:
        raise _integrity_conflict(exc) from exc
    details = {
        "from": previous,
        "to": vehicle.registration_number,
        "transporter": delivery.transporter.name if delivery.transporter else None,
    }
    _event(delivery, DeliveryEventType.VEHICLE_ASSIGNED, actor, details=details)
    audit.record(AuditAction.DELIVERY_VEHICLE_ASSIGNED, actor=actor, entity=delivery, changes=details)
    return delivery


def _arrive(actor, delivery: CaneDelivery, arrived_at: datetime | None, remarks: str) -> CaneDelivery:
    if delivery.status != DeliveryStatus.REGISTERED:
        raise _conflict(f"Arrival is already recorded ({delivery.get_status_display().lower()}).")
    _check_season(delivery.season)
    farmer = Farmer.objects.select_for_update().get(pk=delivery.farmer_id)
    check_farmer_can_supply(farmer)
    if delivery.vehicle_id is None:
        raise _error("Assign the vehicle before recording arrival.", "vehicle")
    now = timezone.now()
    arrived_at = arrived_at or now
    if arrived_at > now + CLOCK_SKEW:
        raise _error("The arrival time cannot be in the future.", "arrived_at")
    arrival_day = timezone.localtime(arrived_at).date()
    _check_delivery_date(arrival_day, delivery.season, "arrived_at")
    delivery.status = DeliveryStatus.ARRIVED
    delivery.arrived_at = arrived_at
    delivery.delivery_date = arrival_day
    delivery.arrival_recorded_by = actor
    delivery.updated_by = actor
    delivery.save()
    if delivery.crop_id:
        mark_harvesting_on_arrival(actor, delivery.crop, arrival_day)
    details = {"arrived_at": arrived_at.isoformat(), "vehicle": delivery.vehicle.registration_number}
    _event(
        delivery,
        DeliveryEventType.ARRIVED,
        actor,
        from_status=DeliveryStatus.REGISTERED,
        to_status=DeliveryStatus.ARRIVED,
        remarks=remarks,
        details=details,
    )
    audit.record(AuditAction.DELIVERY_ARRIVED, actor=actor, entity=delivery, changes=details)
    return delivery


@transaction.atomic
def record_arrival(
    actor, delivery: CaneDelivery, arrived_at: datetime | None = None, remarks: str = ""
) -> CaneDelivery:
    delivery = _lock(delivery)
    return _arrive(actor, delivery, arrived_at, remarks)


def _close(actor, delivery: CaneDelivery, to_status: str, reason: str, event: str, audit_action: str) -> CaneDelivery:
    from_status = delivery.status
    delivery.status = to_status
    delivery.status_reason = reason
    delivery.open_vehicle_key = None
    if delivery.weighment_status == WeighmentStatus.PENDING:
        delivery.weighment_status = WeighmentStatus.NOT_REQUIRED
    delivery.updated_by = actor
    delivery.save()
    _event(delivery, event, actor, from_status=from_status, to_status=to_status, remarks=reason)
    audit.record(audit_action, actor=actor, entity=delivery, changes={"from": from_status, "reason": reason})
    return delivery


@transaction.atomic
def reject_delivery(actor, delivery: CaneDelivery, reason: str) -> CaneDelivery:
    delivery = _lock(delivery)
    if delivery.status != DeliveryStatus.ARRIVED:
        raise _conflict("Only a delivery that has arrived can be rejected. Cancel it if the cane never came.")
    if delivery.weighment_status not in (WeighmentStatus.PENDING,):
        raise _conflict("Weighment has started; the weighbridge must finish or void it first.")
    reason = _require_reason(reason, "rejecting the delivery")
    return _close(
        actor, delivery, DeliveryStatus.REJECTED, reason, DeliveryEventType.REJECTED, AuditAction.DELIVERY_REJECTED
    )


@transaction.atomic
def cancel_delivery(actor, delivery: CaneDelivery, reason: str) -> CaneDelivery:
    delivery = _lock(delivery)
    _ensure_open(delivery, "cancelled")
    if delivery.weighment_status != WeighmentStatus.PENDING:
        raise _conflict("Weighment has started; the delivery can no longer be cancelled.")
    reason = _require_reason(reason, "cancelling the delivery")
    return _close(
        actor, delivery, DeliveryStatus.CANCELLED, reason, DeliveryEventType.CANCELLED, AuditAction.DELIVERY_CANCELLED
    )


@transaction.atomic
def print_receipt(actor, delivery: CaneDelivery) -> CaneDelivery:
    """Count each print so reprints are marked as duplicate copies."""
    delivery = _lock(delivery)
    if delivery.status == DeliveryStatus.CANCELLED:
        raise _conflict("A cancelled delivery has no receipt.")
    delivery.receipt_print_count += 1
    delivery.save(update_fields=["receipt_print_count", "updated_at"])
    _event(delivery, DeliveryEventType.RECEIPT_PRINTED, actor, details={"copy": delivery.receipt_print_count})
    audit.record(
        AuditAction.DELIVERY_RECEIPT_PRINTED,
        actor=actor,
        entity=delivery,
        changes={"copy": delivery.receipt_print_count},
    )
    return delivery
