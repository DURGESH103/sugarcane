"""Transporters, vehicles and cane deliveries.

Delivery status:
REGISTERED ──record arrival──► ARRIVED ──weighment completed (Phase 4)──► ACCEPTED
     │                            │
     └── cancel ──► CANCELLED     └── reject ──► REJECTED

The weighment status is filled by the weighbridge module (Phase 4); until then a delivery that has
arrived waits for weighment and has no accepted weight.
"""

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.accounts.validators import mobile_validator
from apps.core.models import AuditedModel


class Transporter(AuditedModel):
    name = models.CharField(max_length=150)
    name_key = models.CharField(max_length=150, db_index=True, editable=False)
    mobile = models.CharField(max_length=10, validators=[mobile_validator], blank=True)
    address = models.CharField(max_length=255, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "transporters"
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return self.name


class VehicleType(models.TextChoices):
    TRUCK = "TRUCK", "Truck"
    TRACTOR_TROLLEY = "TRACTOR_TROLLEY", "Tractor with trolley"
    BULLOCK_CART = "BULLOCK_CART", "Bullock cart"
    OTHER = "OTHER", "Other"


class Vehicle(AuditedModel):
    registration_number = models.CharField(
        max_length=20, unique=True, help_text="Stored in capitals without spaces, for example BR22AB1234."
    )
    vehicle_type = models.CharField(max_length=16, choices=VehicleType.choices)
    transporter = models.ForeignKey(
        Transporter, null=True, blank=True, on_delete=models.PROTECT, related_name="vehicles"
    )
    owner_name = models.CharField(max_length=150, blank=True, help_text="When the vehicle has no transporter.")
    remarks = models.CharField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "vehicles"
        ordering = ["registration_number"]

    def __str__(self) -> str:
        return self.registration_number


class DeliveryStatus(models.TextChoices):
    REGISTERED = "REGISTERED", "Registered"
    ARRIVED = "ARRIVED", "Arrived at factory"
    ACCEPTED = "ACCEPTED", "Accepted"
    REJECTED = "REJECTED", "Rejected"
    CANCELLED = "CANCELLED", "Cancelled"


class WeighmentStatus(models.TextChoices):
    PENDING = "PENDING", "Awaiting weighment"
    IN_PROGRESS = "IN_PROGRESS", "Weighment in progress"
    COMPLETED = "COMPLETED", "Weighed"
    NOT_REQUIRED = "NOT_REQUIRED", "Not weighed"


#: Deliveries still on their way through the factory gate; their vehicle is busy.
OPEN_DELIVERY_STATUSES = (DeliveryStatus.REGISTERED, DeliveryStatus.ARRIVED)
#: Closed without cane being taken in.
CLOSED_UNSUCCESSFUL_STATUSES = (DeliveryStatus.REJECTED, DeliveryStatus.CANCELLED)


class CaneDelivery(AuditedModel):
    delivery_number = models.CharField(max_length=30, unique=True, help_text="For example DL-2627-000123.")
    season = models.ForeignKey("seasons.Season", on_delete=models.PROTECT, related_name="deliveries")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="deliveries")
    crop = models.ForeignKey(
        "land.CropRegistration", null=True, blank=True, on_delete=models.PROTECT, related_name="deliveries"
    )
    variety = models.ForeignKey("land.CaneVariety", on_delete=models.PROTECT, related_name="deliveries")
    vehicle = models.ForeignKey(Vehicle, null=True, blank=True, on_delete=models.PROTECT, related_name="deliveries")
    transporter = models.ForeignKey(
        Transporter, null=True, blank=True, on_delete=models.PROTECT, related_name="deliveries"
    )
    driver_name = models.CharField(max_length=150, blank=True)
    driver_mobile = models.CharField(max_length=10, validators=[mobile_validator], blank=True)
    slip_number = models.CharField(max_length=40, blank=True, help_text="Factory-issued slip or permit number.")
    #: "<season>:<SLIP>" when a slip number is given (unique per season), else NULL.
    slip_key = models.CharField(max_length=60, unique=True, null=True, blank=True, editable=False)
    delivery_date = models.DateField(db_index=True)
    arrived_at = models.DateTimeField(null=True, blank=True)
    arrival_recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    status = models.CharField(max_length=12, choices=DeliveryStatus.choices, default=DeliveryStatus.REGISTERED)
    weighment_status = models.CharField(max_length=12, choices=WeighmentStatus.choices, default=WeighmentStatus.PENDING)
    accepted_weight_kg = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(0)],
        help_text="Net cane accepted, from the completed weighment.",
    )
    accepted_at = models.DateTimeField(null=True, blank=True)
    status_reason = models.CharField(max_length=500, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    #: Vehicle id while the delivery is open (unique: a vehicle carries one load at a time), else NULL.
    open_vehicle_key = models.PositiveBigIntegerField(unique=True, null=True, blank=True, editable=False)
    #: Sent by the client with each new delivery so a repeated submission returns the first one.
    client_request_id = models.UUIDField(unique=True, null=True, blank=True, editable=False)
    receipt_print_count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "cane_deliveries"
        ordering = ["-delivery_date", "-id"]
        verbose_name_plural = "cane deliveries"
        indexes = [
            models.Index(fields=["season", "status"], name="ix_delivery_season_status"),
            models.Index(fields=["farmer", "season"], name="ix_delivery_farmer_season"),
            models.Index(fields=["status", "delivery_date"], name="ix_delivery_status_date"),
        ]

    def __str__(self) -> str:
        return self.delivery_number

    @property
    def is_open(self) -> bool:
        return self.status in OPEN_DELIVERY_STATUSES


class DeliveryEventType(models.TextChoices):
    CREATED = "CREATED", "Delivery registered"
    UPDATED = "UPDATED", "Details changed"
    VEHICLE_ASSIGNED = "VEHICLE_ASSIGNED", "Vehicle assigned"
    ARRIVED = "ARRIVED", "Arrived at factory"
    ACCEPTED = "ACCEPTED", "Accepted"
    REJECTED = "REJECTED", "Rejected"
    CANCELLED = "CANCELLED", "Cancelled"
    RECEIPT_PRINTED = "RECEIPT_PRINTED", "Receipt printed"
    # Phase 4: weighbridge
    WEIGHMENT_STARTED = "WEIGHMENT_STARTED", "Gross weight recorded"
    WEIGHMENT_VOIDED = "WEIGHMENT_VOIDED", "Weighment voided"
    WEIGHT_CORRECTED = "WEIGHT_CORRECTED", "Weight corrected"


class DeliveryEvent(models.Model):
    """Timeline of a delivery: who did what and when."""

    delivery = models.ForeignKey(CaneDelivery, on_delete=models.CASCADE, related_name="events")
    event = models.CharField(max_length=20, choices=DeliveryEventType.choices)
    from_status = models.CharField(max_length=12, choices=DeliveryStatus.choices, blank=True)
    to_status = models.CharField(max_length=12, choices=DeliveryStatus.choices, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "cane_delivery_events"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.delivery_id}: {self.event}"
