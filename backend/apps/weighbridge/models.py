"""Weighbridge devices, their readings and logs, weighments and weight corrections.

Two weighings per delivery (approved workflow): the loaded vehicle is weighed in (gross), unloads,
and is weighed out empty (tare). Net = gross − tare becomes the delivery's accepted weight.

Weighment status:
IN_PROGRESS (gross captured) ──tare──► (tare captured) ──confirm──► COMPLETED
     └──────────── void (with reason) ───────────► VOIDED

Captured values (``gross_kg``, ``tare_kg``) are the originals and are never changed. An approved
correction changes the effective values (``effective_gross_kg``, ``effective_tare_kg``, ``net_kg``)
and is kept with the value it replaced.
"""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import AuditedModel

WEIGHT = {"max_digits": 12, "decimal_places": 3}


class ConnectionType(models.TextChoices):
    SERIAL = "SERIAL", "RS232 serial"
    USB_SERIAL = "USB_SERIAL", "USB-to-serial"
    TCP = "TCP", "TCP/IP"
    MANUFACTURER_API = "MANUFACTURER_API", "Manufacturer API"
    SIMULATOR = "SIMULATOR", "Simulator (testing only)"


class AgentStatus(models.TextChoices):
    UNKNOWN = "UNKNOWN", "Never connected"
    CONNECTED = "CONNECTED", "Connected"
    RECONNECTING = "RECONNECTING", "Reconnecting"
    ERROR = "ERROR", "Error"


class WeightUnit(models.TextChoices):
    KG = "KG", "Kilograms"
    QUINTAL = "QUINTAL", "Quintals"
    TONNE = "TONNE", "Tonnes"


UNIT_TO_KG = {WeightUnit.KG: Decimal("1"), WeightUnit.QUINTAL: Decimal("100"), WeightUnit.TONNE: Decimal("1000")}


class WeighbridgeDevice(AuditedModel):
    code = models.CharField(max_length=20, unique=True, help_text="Short name printed on slips, e.g. WB-1.")
    name = models.CharField(max_length=120)
    location = models.CharField(max_length=200, blank=True)
    connection_type = models.CharField(max_length=20, choices=ConnectionType.choices)
    #: Port, baud rate, parity… or host and port; validated per connection type.
    connection_settings = models.JSONField(default=dict, blank=True)
    #: How the agent turns a raw frame into a weight: regex with a (?P<weight>…) group, unit, divisor…
    parser_settings = models.JSONField(default=dict, blank=True)
    capacity_kg = models.DecimalField(**WEIGHT, validators=[MinValueValidator(Decimal("1"))])
    min_weight_kg = models.DecimalField(**WEIGHT, default=Decimal("0"), validators=[MinValueValidator(Decimal("0"))])
    resolution_kg = models.DecimalField(
        **WEIGHT, default=Decimal("10"), validators=[MinValueValidator(Decimal("0.001"))], help_text="Scale division."
    )
    stability_count = models.PositiveSmallIntegerField(default=3, help_text="Steady readings needed to call it stable.")
    stability_tolerance_kg = models.DecimalField(**WEIGHT, default=Decimal("10"))
    max_reading_age_seconds = models.PositiveSmallIntegerField(default=10)
    is_active = models.BooleanField(default=True)
    # Agent authentication: only a hash of the key is stored; the key is shown once when issued.
    api_key_hash = models.CharField(max_length=64, blank=True, editable=False)
    api_key_prefix = models.CharField(max_length=12, blank=True, editable=False)
    api_key_issued_at = models.DateTimeField(null=True, blank=True, editable=False)
    # Reported by the agent's heartbeat.
    last_seen_at = models.DateTimeField(null=True, blank=True)
    agent_status = models.CharField(max_length=14, choices=AgentStatus.choices, default=AgentStatus.UNKNOWN)
    agent_message = models.CharField(max_length=300, blank=True)
    agent_version = models.CharField(max_length=40, blank=True)

    class Meta:
        db_table = "weighbridge_devices"
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} ({self.name})"


class DeviceCalibration(models.Model):
    device = models.ForeignKey(WeighbridgeDevice, on_delete=models.PROTECT, related_name="calibrations")
    calibrated_on = models.DateField()
    valid_until = models.DateField()
    certificate_number = models.CharField(max_length=80)
    agency = models.CharField(max_length=150, blank=True, help_text="Who calibrated or stamped it.")
    remarks = models.CharField(max_length=500, blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "weighbridge_calibrations"
        ordering = ["-calibrated_on", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(valid_until__gte=models.F("calibrated_on")), name="ck_calibration_dates"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.device_id}: {self.certificate_number}"


class DeviceReading(models.Model):
    """A weight sent by the agent. Kept exactly as received; a reading can back one capture only."""

    device = models.ForeignKey(WeighbridgeDevice, on_delete=models.PROTECT, related_name="readings")
    reading_id = models.UUIDField(unique=True, help_text="Set by the agent, so a resent reading is not stored twice.")
    weight_kg = models.DecimalField(**WEIGHT)
    is_stable = models.BooleanField(default=False)
    is_valid = models.BooleanField(default=True)
    invalid_reason = models.CharField(max_length=200, blank=True)
    device_timestamp = models.DateTimeField(null=True, blank=True, help_text="Clock of the weighbridge PC.")
    received_at = models.DateTimeField(auto_now_add=True, db_index=True)
    raw_frame = models.CharField(max_length=255, blank=True)

    class Meta:
        db_table = "weighbridge_readings"
        ordering = ["-received_at", "-id"]
        indexes = [models.Index(fields=["device", "received_at"], name="ix_reading_device_time")]

    def __str__(self) -> str:
        return f"{self.device_id}: {self.weight_kg} kg"


class DeviceLogEvent(models.TextChoices):
    CONNECTED = "CONNECTED", "Connected"
    DISCONNECTED = "DISCONNECTED", "Disconnected"
    RECONNECTING = "RECONNECTING", "Reconnecting"
    ERROR = "ERROR", "Error"
    READING_REJECTED = "READING_REJECTED", "Reading rejected"
    KEY_ISSUED = "KEY_ISSUED", "Agent key issued"
    CONFIG_CHANGED = "CONFIG_CHANGED", "Configuration changed"
    CALIBRATED = "CALIBRATED", "Calibration recorded"
    AGENT_STARTED = "AGENT_STARTED", "Agent started"


class DeviceLog(models.Model):
    device = models.ForeignKey(WeighbridgeDevice, on_delete=models.PROTECT, related_name="logs")
    event = models.CharField(max_length=20, choices=DeviceLogEvent.choices)
    message = models.CharField(max_length=500, blank=True)
    details = models.JSONField(default=dict, blank=True)
    occurred_at = models.DateTimeField(null=True, blank=True, help_text="Agent clock, when sent by the agent.")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "weighbridge_device_logs"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.device_id}: {self.event}"


class WeightSource(models.TextChoices):
    DEVICE = "DEVICE", "Weighbridge"
    MANUAL = "MANUAL", "Manual entry"


class WeighmentStatus(models.TextChoices):
    IN_PROGRESS = "IN_PROGRESS", "In progress"
    COMPLETED = "COMPLETED", "Completed"
    VOIDED = "VOIDED", "Voided"


class Weighment(AuditedModel):
    slip_number = models.CharField(max_length=30, unique=True, help_text="For example WS-2627-000001.")
    delivery = models.ForeignKey("procurement.CaneDelivery", on_delete=models.PROTECT, related_name="weighments")
    #: Delivery id while the weighment is not voided: one live weighment per delivery.
    active_key = models.PositiveBigIntegerField(unique=True, null=True, blank=True, editable=False)
    season = models.ForeignKey("seasons.Season", on_delete=models.PROTECT, related_name="weighments")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="weighments")
    vehicle_number = models.CharField(max_length=20, help_text="Snapshot of the vehicle weighed.")
    status = models.CharField(max_length=12, choices=WeighmentStatus.choices, default=WeighmentStatus.IN_PROGRESS)
    # Gross: loaded vehicle weighed in. Original capture, never changed.
    gross_kg = models.DecimalField(**WEIGHT, null=True, blank=True)
    gross_at = models.DateTimeField(null=True, blank=True)
    gross_source = models.CharField(max_length=8, choices=WeightSource.choices, blank=True)
    gross_device = models.ForeignKey(
        WeighbridgeDevice, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    gross_reading = models.OneToOneField(
        DeviceReading, null=True, blank=True, on_delete=models.PROTECT, related_name="gross_of"
    )
    gross_operator = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    gross_notes = models.CharField(max_length=500, blank=True)
    # Tare: empty vehicle weighed out.
    tare_kg = models.DecimalField(**WEIGHT, null=True, blank=True)
    tare_at = models.DateTimeField(null=True, blank=True)
    tare_source = models.CharField(max_length=8, choices=WeightSource.choices, blank=True)
    tare_device = models.ForeignKey(
        WeighbridgeDevice, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    tare_reading = models.OneToOneField(
        DeviceReading, null=True, blank=True, on_delete=models.PROTECT, related_name="tare_of"
    )
    tare_operator = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    tare_notes = models.CharField(max_length=500, blank=True)
    effective_gross_kg = models.DecimalField(**WEIGHT, null=True, blank=True)
    effective_tare_kg = models.DecimalField(**WEIGHT, null=True, blank=True)
    net_kg = models.DecimalField(**WEIGHT, null=True, blank=True)
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    confirmed_at = models.DateTimeField(null=True, blank=True)
    #: Factory-local date of confirmation, for day reports without database time-zone conversion.
    confirmed_on = models.DateField(null=True, blank=True, db_index=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.CharField(max_length=500, blank=True)
    slip_print_count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "weighments"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["season", "status"], name="ix_weighment_season_status"),
            models.Index(fields=["status", "confirmed_at"], name="ix_weighment_status_time"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(gross_kg__isnull=True) | models.Q(gross_kg__gt=0), name="ck_weighment_gross_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(tare_kg__isnull=True) | models.Q(tare_kg__gt=0), name="ck_weighment_tare_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(net_kg__isnull=True) | models.Q(net_kg__gt=0), name="ck_weighment_net_positive"
            ),
        ]

    def __str__(self) -> str:
        return self.slip_number


class CorrectionField(models.TextChoices):
    GROSS = "GROSS", "Gross weight"
    TARE = "TARE", "Tare weight"


class CorrectionStatus(models.TextChoices):
    PENDING = "PENDING", "Waiting for approval"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"


class WeightCorrection(models.Model):
    weighment = models.ForeignKey(Weighment, on_delete=models.PROTECT, related_name="corrections")
    field = models.CharField(max_length=5, choices=CorrectionField.choices)
    current_kg = models.DecimalField(**WEIGHT, help_text="Effective value when the correction was requested.")
    corrected_kg = models.DecimalField(**WEIGHT, validators=[MinValueValidator(Decimal("0.001"))])
    reason = models.CharField(max_length=500)
    status = models.CharField(max_length=8, choices=CorrectionStatus.choices, default=CorrectionStatus.PENDING)
    #: "<weighment>:<field>" while pending: one open request per weight.
    pending_key = models.CharField(max_length=40, unique=True, null=True, blank=True, editable=False)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_remarks = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "weighment_corrections"
        ordering = ["-requested_at", "-id"]

    def __str__(self) -> str:
        return f"{self.weighment_id}: {self.field} → {self.corrected_kg}"


class WeighmentEvent(models.Model):
    """Timeline of a weighment: captures, confirmation, corrections, voiding, prints."""

    weighment = models.ForeignKey(Weighment, on_delete=models.PROTECT, related_name="events")
    event = models.CharField(max_length=24)
    label = models.CharField(max_length=120)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "weighment_events"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.weighment_id}: {self.event}"
