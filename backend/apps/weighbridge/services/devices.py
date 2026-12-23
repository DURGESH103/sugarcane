"""Weighbridge devices: configuration, agent keys, calibration and connection status."""

import hashlib
import re
import secrets
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import (
    AgentStatus,
    ConnectionType,
    DeviceCalibration,
    DeviceLog,
    DeviceLogEvent,
    WeighbridgeDevice,
    WeightUnit,
)

#: A device whose agent has not sent a heartbeat for this long is shown as offline.
ONLINE_WINDOW = timedelta(seconds=20)
KEY_PREFIX = "wbk_"

SERIAL_PARITY = {"N", "E", "O", "M", "S"}
SERIAL_BAUD = {1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200}
EDITABLE_FIELDS = (
    "code",
    "name",
    "location",
    "connection_type",
    "connection_settings",
    "parser_settings",
    "capacity_kg",
    "min_weight_kg",
    "resolution_kg",
    "stability_count",
    "stability_tolerance_kg",
    "max_reading_age_seconds",
    "is_active",
)


def _invalid(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="validation_error", fields={field: [message]})


# --------------------------------------------------------------------------- configuration checks
def clean_connection_settings(connection_type: str, raw: dict) -> dict:
    """Keep only the settings that apply to the connection type, and check them.

    Nothing here assumes a particular weighbridge: the values come from the device's manual.
    """
    raw = raw or {}
    if connection_type in (ConnectionType.SERIAL, ConnectionType.USB_SERIAL):
        port = str(raw.get("port", "")).strip()
        if not port:
            raise _invalid("connection_settings", "Enter the serial port, for example COM3 or /dev/ttyUSB0.")
        try:
            baudrate = int(raw.get("baudrate", 0))
            bytesize = int(raw.get("bytesize", 8))
            stopbits = float(raw.get("stopbits", 1))
        except (TypeError, ValueError) as exc:
            raise _invalid("connection_settings", "Baud rate, data bits and stop bits must be numbers.") from exc
        parity = str(raw.get("parity", "N")).upper()[:1]
        if baudrate not in SERIAL_BAUD:
            raise _invalid(
                "connection_settings", f"Choose a baud rate from {', '.join(map(str, sorted(SERIAL_BAUD)))}."
            )
        if bytesize not in (5, 6, 7, 8) or stopbits not in (1, 1.5, 2) or parity not in SERIAL_PARITY:
            raise _invalid(
                "connection_settings", "Check the data bits (5–8), parity (N/E/O/M/S) and stop bits (1, 1.5, 2)."
            )
        return {"port": port, "baudrate": baudrate, "bytesize": bytesize, "parity": parity, "stopbits": stopbits}
    if connection_type == ConnectionType.TCP:
        host = str(raw.get("host", "")).strip()
        try:
            port = int(raw.get("port", 0))
        except (TypeError, ValueError) as exc:
            raise _invalid("connection_settings", "The TCP port must be a number.") from exc
        if not host or not 1 <= port <= 65535:
            raise _invalid("connection_settings", "Enter the indicator's IP address or host name and its TCP port.")
        return {"host": host, "port": port}
    if connection_type == ConnectionType.MANUFACTURER_API:
        url = str(raw.get("url", "")).strip()
        if not url.startswith(("http://", "https://")):
            raise _invalid("connection_settings", "Enter the manufacturer API address (http:// or https://).")
        # Credentials for the manufacturer API live in the agent's own configuration, never here.
        return {"url": url, "poll_seconds": max(1, min(60, int(raw.get("poll_seconds", 1) or 1)))}
    if connection_type == ConnectionType.SIMULATOR:
        return {}
    raise _invalid("connection_type", "Choose how the weighbridge is connected.")


def clean_parser_settings(raw: dict) -> dict:
    """How the agent reads a weight out of one frame sent by the indicator.

    ``pattern`` must contain a named group ``weight``; an optional ``stable`` group whose text equals
    ``stable_value`` marks a stable reading reported by the indicator itself.
    """
    raw = raw or {}
    pattern = str(raw.get("pattern", "")).strip()
    if pattern:
        try:
            compiled = re.compile(pattern)
        except re.error as exc:
            raise _invalid("parser_settings", f"The frame pattern is not a valid regular expression: {exc}.") from exc
        if "weight" not in compiled.groupindex:
            raise _invalid(
                "parser_settings", "The frame pattern needs a named group called weight, e.g. (?P<weight>\\d+)."
            )
    unit = str(raw.get("unit", WeightUnit.KG)).upper()
    if unit not in WeightUnit.values:
        raise _invalid("parser_settings", "The unit must be KG, QUINTAL or TONNE.")
    try:
        divisor = int(raw.get("divisor", 1))
    except (TypeError, ValueError) as exc:
        raise _invalid("parser_settings", "The divisor must be a whole number such as 1, 10 or 100.") from exc
    if divisor not in (1, 10, 100, 1000):
        raise _invalid("parser_settings", "The divisor must be 1, 10, 100 or 1000.")
    terminator = str(raw.get("terminator", "\\r\\n"))[:8]
    return {
        "pattern": pattern,
        "unit": unit,
        "divisor": divisor,
        "stable_value": str(raw.get("stable_value", ""))[:10],
        "terminator": terminator,
    }


def _check_limits(device: WeighbridgeDevice) -> None:
    if device.min_weight_kg >= device.capacity_kg:
        raise _invalid("min_weight_kg", "The minimum weight must be below the capacity.")
    if device.resolution_kg <= 0 or device.resolution_kg > device.capacity_kg:
        raise _invalid("resolution_kg", "The scale division must be positive and below the capacity.")
    if not 1 <= device.stability_count <= 20:
        raise _invalid("stability_count", "Use between 1 and 20 steady readings.")
    if not 2 <= device.max_reading_age_seconds <= 120:
        raise _invalid("max_reading_age_seconds", "Use between 2 and 120 seconds.")
    needs_parser = device.connection_type not in (ConnectionType.SIMULATOR,)
    if needs_parser and device.is_active and not device.parser_settings.get("pattern"):
        raise _invalid(
            "parser_settings",
            "Enter the frame pattern from the indicator's manual before activating a real device, "
            "or keep it inactive until the protocol is known.",
        )


def log(device: WeighbridgeDevice, event: str, message: str = "", details: dict | None = None, occurred_at=None):
    return DeviceLog.objects.create(
        device=device, event=event, message=message[:500], details=details or {}, occurred_at=occurred_at
    )


@transaction.atomic
def save_device(actor, data: dict, instance: WeighbridgeDevice | None = None) -> WeighbridgeDevice:
    device = instance or WeighbridgeDevice(created_by=actor)
    if instance is not None:
        device = WeighbridgeDevice.objects.select_for_update().get(pk=instance.pk)
    before = {k: _plain(getattr(device, k)) for k in EDITABLE_FIELDS} if instance else {}
    for key in EDITABLE_FIELDS:
        if key in data:
            value = data[key]
            setattr(device, key, value.strip() if isinstance(value, str) else value)
    device.code = device.code.upper()
    device.connection_settings = clean_connection_settings(device.connection_type, device.connection_settings)
    device.parser_settings = clean_parser_settings(device.parser_settings)
    others = WeighbridgeDevice.objects.exclude(pk=device.pk) if device.pk else WeighbridgeDevice.objects.all()
    if others.filter(code__iexact=device.code).exists():
        raise ServiceError(
            f"The code {device.code} is already used.",
            code="duplicate",
            status_code=409,
            fields={"code": ["Already used."]},
        )
    _check_limits(device)
    device.updated_by = actor
    device.save()
    after = {k: _plain(getattr(device, k)) for k in EDITABLE_FIELDS}
    changes = {k: {"from": before.get(k), "to": v} for k, v in after.items() if before.get(k) != v}
    if changes:
        if instance:
            log(device, DeviceLogEvent.CONFIG_CHANGED, "Configuration changed.", {"fields": sorted(changes)})
        audit.record(
            AuditAction.DEVICE_UPDATED if instance else AuditAction.DEVICE_CREATED,
            actor=actor,
            entity=device,
            changes=changes,
        )
    return device


def _plain(value):
    if isinstance(value, Decimal):
        return str(value)
    return value


# --------------------------------------------------------------------------- agent keys
def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


@transaction.atomic
def issue_key(actor, device: WeighbridgeDevice) -> str:
    """Create a new agent key (any previous key stops working). The key is returned once and never stored."""
    device = WeighbridgeDevice.objects.select_for_update().get(pk=device.pk)
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    device.api_key_hash = hash_key(key)
    device.api_key_prefix = key[: len(KEY_PREFIX) + 6]
    device.api_key_issued_at = timezone.now()
    device.updated_by = actor
    device.save(update_fields=["api_key_hash", "api_key_prefix", "api_key_issued_at", "updated_by", "updated_at"])
    log(device, DeviceLogEvent.KEY_ISSUED, f"New agent key issued by {actor.full_name}. Earlier keys no longer work.")
    audit.record(AuditAction.DEVICE_KEY_ISSUED, actor=actor, entity=device, changes={"prefix": device.api_key_prefix})
    return key


def device_for_key(key: str) -> WeighbridgeDevice | None:
    if not key or not key.startswith(KEY_PREFIX):
        return None
    device = WeighbridgeDevice.objects.filter(api_key_hash=hash_key(key)).first()
    if device is None or not secrets.compare_digest(device.api_key_hash, hash_key(key)):
        return None
    return device


# --------------------------------------------------------------------------- calibration
@transaction.atomic
def record_calibration(actor, device: WeighbridgeDevice, data: dict) -> DeviceCalibration:
    if data["valid_until"] < data["calibrated_on"]:
        raise _invalid("valid_until", "The validity must end on or after the calibration date.")
    if data["calibrated_on"] > timezone.localdate():
        raise _invalid("calibrated_on", "The calibration date cannot be in the future.")
    calibration = DeviceCalibration.objects.create(device=device, recorded_by=actor, **data)
    log(
        device,
        DeviceLogEvent.CALIBRATED,
        f"Calibration {calibration.certificate_number} recorded, valid until {calibration.valid_until}.",
    )
    audit.record(
        AuditAction.DEVICE_CALIBRATED,
        actor=actor,
        entity=device,
        changes={
            "certificate_number": calibration.certificate_number,
            "calibrated_on": str(calibration.calibrated_on),
            "valid_until": str(calibration.valid_until),
        },
    )
    return calibration


def calibration_state(device: WeighbridgeDevice) -> dict:
    latest = device.calibrations.order_by("-valid_until").first()
    today = timezone.localdate()
    if latest is None:
        return {"state": "NONE", "valid_until": None, "certificate_number": ""}
    state = "VALID" if latest.valid_until >= today else "EXPIRED"
    if state == "VALID" and latest.valid_until <= today + timedelta(days=30):
        state = "EXPIRING"
    return {"state": state, "valid_until": latest.valid_until, "certificate_number": latest.certificate_number}


# --------------------------------------------------------------------------- status
def connection_state(device: WeighbridgeDevice, now=None) -> str:
    """ONLINE, OFFLINE, ERROR or NEVER (no agent has connected yet)."""
    now = now or timezone.now()
    if device.last_seen_at is None:
        return "NEVER"
    if now - device.last_seen_at > ONLINE_WINDOW:
        return "OFFLINE"
    if device.agent_status in (AgentStatus.ERROR, AgentStatus.RECONNECTING):
        return "ERROR"
    return "ONLINE"
