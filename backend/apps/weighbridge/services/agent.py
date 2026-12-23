"""What the local weighbridge agent sends: readings, heartbeats and log events.

Readings are stored exactly as received. A resent reading (same ``reading_id``) is ignored, so the
agent can safely resend its offline queue. Readings that fail a check are still stored, marked
invalid with the reason, and can never be used for a weighment.
"""

from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.utils import timezone

from ..models import AgentStatus, DeviceLog, DeviceLogEvent, DeviceReading, WeighbridgeDevice
from .devices import connection_state, log

MAX_BATCH = 200


def _validate(device: WeighbridgeDevice, weight: Decimal) -> str:
    if weight < 0:
        return "Negative weight (scale not zeroed)."
    if weight > device.capacity_kg:
        return f"Above the weighbridge capacity of {device.capacity_kg.normalize():f} kg."
    return ""


def ingest_readings(device: WeighbridgeDevice, readings: list[dict]) -> dict:
    """Store a batch of readings from the agent. Returns counts for the agent's log."""
    stored = duplicates = invalid = 0
    now = timezone.now()
    known = set(
        DeviceReading.objects.filter(reading_id__in=[r["reading_id"] for r in readings]).values_list(
            "reading_id", flat=True
        )
    )
    for item in readings[:MAX_BATCH]:
        if item["reading_id"] in known:
            duplicates += 1
            continue
        try:
            weight = Decimal(str(item["weight_kg"])).quantize(Decimal("0.001"))
        except (InvalidOperation, ValueError):
            weight = None
        reason = "Not a number." if weight is None else _validate(device, weight)
        # Both clocks are kept; freshness is judged by the server's receive time.
        device_ts = item.get("device_timestamp")
        try:
            with transaction.atomic():
                DeviceReading.objects.create(
                    device=device,
                    reading_id=item["reading_id"],
                    weight_kg=weight if weight is not None else Decimal("0"),
                    is_stable=bool(item.get("is_stable")) and not reason,
                    is_valid=not reason,
                    invalid_reason=reason,
                    device_timestamp=device_ts,
                    raw_frame=(item.get("raw_frame") or "")[:255],
                )
        except IntegrityError:
            duplicates += 1  # the same reading arrived twice at once
            continue
        stored += 1
        if reason:
            invalid += 1
    if invalid:
        _log_rejections(device, invalid, now)
    WeighbridgeDevice.objects.filter(pk=device.pk).update(last_seen_at=now)
    return {"stored": stored, "duplicates": duplicates, "invalid": invalid}


REJECTION_LOG_INTERVAL = timedelta(minutes=1)


def _log_rejections(device: WeighbridgeDevice, count: int, now) -> None:
    """At most one log entry per minute per device, so a drifting scale does not flood the log."""
    recent = (
        DeviceLog.objects.filter(
            device=device, event=DeviceLogEvent.READING_REJECTED, created_at__gte=now - REJECTION_LOG_INTERVAL
        )
        .order_by("-created_at")
        .first()
    )
    if recent is None:
        log(device, DeviceLogEvent.READING_REJECTED, f"{count} reading(s) failed validation.", {"count": count})
        return
    total = int(recent.details.get("count", 0)) + count
    recent.details = {**recent.details, "count": total}
    recent.message = f"{total} reading(s) failed validation."
    recent.save(update_fields=["details", "message"])


def heartbeat(device: WeighbridgeDevice, status: str, message: str = "", version: str = "") -> dict:
    previous = connection_state(device)
    status = status if status in AgentStatus.values else AgentStatus.UNKNOWN
    WeighbridgeDevice.objects.filter(pk=device.pk).update(
        last_seen_at=timezone.now(), agent_status=status, agent_message=message[:300], agent_version=version[:40]
    )
    if previous in ("NEVER", "OFFLINE") and status == AgentStatus.CONNECTED:
        log(device, DeviceLogEvent.CONNECTED, "Agent connected." if previous == "NEVER" else "Agent back online.")
    return {"server_time": timezone.now().isoformat()}


def record_agent_events(device: WeighbridgeDevice, events: list[dict]) -> int:
    allowed = {
        DeviceLogEvent.CONNECTED,
        DeviceLogEvent.DISCONNECTED,
        DeviceLogEvent.RECONNECTING,
        DeviceLogEvent.ERROR,
        DeviceLogEvent.AGENT_STARTED,
    }
    count = 0
    for event in events[:50]:
        if event.get("event") in allowed:
            log(
                device,
                event["event"],
                str(event.get("message", "")),
                event.get("details") or {},
                event.get("occurred_at"),
            )
            count += 1
    return count


def agent_config(device: WeighbridgeDevice) -> dict:
    """Settings the agent needs to read this device. No secrets are included."""
    return {
        "code": device.code,
        "connection_type": device.connection_type,
        "connection_settings": device.connection_settings,
        "parser_settings": device.parser_settings,
        "capacity_kg": str(device.capacity_kg),
        "min_weight_kg": str(device.min_weight_kg),
        "resolution_kg": str(device.resolution_kg),
        "stability_count": device.stability_count,
        "stability_tolerance_kg": str(device.stability_tolerance_kg),
        "is_active": device.is_active,
    }


def live_reading(device: WeighbridgeDevice) -> dict:
    """The newest reading if it is recent enough to show, plus the connection state."""
    since = timezone.now() - timedelta(seconds=device.max_reading_age_seconds)
    reading = device.readings.filter(received_at__gte=since).order_by("-received_at", "-id").first()
    return {
        "connection": connection_state(device),
        "agent_status": device.agent_status,
        "agent_message": device.agent_message,
        "last_seen_at": device.last_seen_at,
        "reading": None
        if reading is None
        else {
            "reading_id": str(reading.reading_id),
            "weight_kg": str(reading.weight_kg),
            "is_stable": reading.is_stable,
            "is_valid": reading.is_valid,
            "invalid_reason": reading.invalid_reason,
            "received_at": reading.received_at,
            "device_timestamp": reading.device_timestamp,
        },
    }
