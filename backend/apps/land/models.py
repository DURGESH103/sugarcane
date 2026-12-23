"""Farmer land, cane varieties, area units and crop registrations.

A land record is one plot (survey / khesra number in a village) held by a farmer. Each season the
farmer registers the cane planted on it; past seasons' registrations form the crop history.

Crop status:
REGISTERED ──start harvest──► HARVESTING ──complete──► HARVESTED
     │                              │                       │
     └──────── complete ────────────┼──────────────────────►│
     └────────────── cancel ────────┴──► CANCELLED          └── reopen ──► HARVESTING (open season only)
"""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import AuditedModel

AREA_MIN = Decimal("0.0001")


class CaneVariety(AuditedModel):
    code = models.CharField(max_length=30, unique=True, help_text="For example Co 0238.")
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "cane_varieties"
        ordering = ["code"]

    def __str__(self) -> str:
        return self.code if self.name == self.code else f"{self.code} ({self.name})"


class AreaUnit(AuditedModel):
    """A unit of land area. Hectare and acre are fixed; local units (bigha, kattha, dhur…) differ by
    district, so the factory enters their size in hectares, or leaves it blank when it varies."""

    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=60)
    hectares_per_unit = models.DecimalField(
        max_digits=18,
        decimal_places=10,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.0000000001"))],
        help_text="Size of one unit in hectares. Blank when it is not fixed.",
    )
    is_system = models.BooleanField(default=False, editable=False, help_text="Hectare and acre cannot be changed.")
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "area_units"
        ordering = ["-is_system", "name"]

    def __str__(self) -> str:
        return self.name

    def to_hectares(self, value: Decimal | None) -> Decimal | None:
        if value is None or self.hectares_per_unit is None:
            return None
        return (value * self.hectares_per_unit).quantize(Decimal("0.0001"))


class IrrigationType(models.TextChoices):
    CANAL = "CANAL", "Canal"
    TUBE_WELL = "TUBE_WELL", "Tube well / borewell"
    OPEN_WELL = "OPEN_WELL", "Open well"
    RIVER = "RIVER", "River / lift irrigation"
    RAINFED = "RAINFED", "Rain-fed"
    OTHER = "OTHER", "Other"


class LandRecord(AuditedModel):
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="land_records")
    village = models.ForeignKey("locations.Village", on_delete=models.PROTECT, related_name="land_records")
    survey_number = models.CharField(max_length=50, help_text="Survey / khesra / plot number.")
    survey_key = models.CharField(max_length=50, db_index=True, editable=False)
    khata_number = models.CharField(max_length=50, blank=True)
    area = models.DecimalField(max_digits=12, decimal_places=4, validators=[MinValueValidator(AREA_MIN)])
    area_unit = models.ForeignKey(AreaUnit, on_delete=models.PROTECT, related_name="land_records")
    area_hectares = models.DecimalField(max_digits=14, decimal_places=4, null=True, blank=True, editable=False)
    irrigation_type = models.CharField(max_length=12, choices=IrrigationType.choices, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)
    #: "<farmer>:<village>:<survey_key>" while active, NULL once archived (unique, see Season.active_flag).
    active_key = models.CharField(max_length=80, unique=True, null=True, blank=True, editable=False)
    archived_at = models.DateTimeField(null=True, blank=True)
    archived_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    archive_reason = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "land_records"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["village", "survey_key"], name="ix_land_village_survey"),
            models.Index(fields=["farmer", "is_active"], name="ix_land_farmer_active"),
        ]

    def __str__(self) -> str:
        return f"Survey {self.survey_number}, {self.village.name}"


class CropType(models.TextChoices):
    PLANT = "PLANT", "Plant crop"
    RATOON = "RATOON", "Ratoon"


class CropStatus(models.TextChoices):
    REGISTERED = "REGISTERED", "Registered"
    HARVESTING = "HARVESTING", "Harvesting"
    HARVESTED = "HARVESTED", "Harvested"
    CANCELLED = "CANCELLED", "Cancelled"


#: Crops that occupy land and can still supply cane.
OPEN_CROP_STATUSES = (CropStatus.REGISTERED, CropStatus.HARVESTING)


class CropRegistration(AuditedModel):
    registration_number = models.CharField(max_length=30, unique=True, help_text="For example CR-2627-000042.")
    land = models.ForeignKey(LandRecord, on_delete=models.PROTECT, related_name="crops")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="crops")
    season = models.ForeignKey("seasons.Season", on_delete=models.PROTECT, related_name="crops")
    variety = models.ForeignKey(CaneVariety, on_delete=models.PROTECT, related_name="crops")
    crop_type = models.CharField(max_length=8, choices=CropType.choices, default=CropType.PLANT)
    planting_date = models.DateField()
    planted_area = models.DecimalField(max_digits=12, decimal_places=4, validators=[MinValueValidator(AREA_MIN)])
    planted_area_hectares = models.DecimalField(max_digits=14, decimal_places=4, null=True, blank=True, editable=False)
    expected_harvest_date = models.DateField()
    status = models.CharField(max_length=12, choices=CropStatus.choices, default=CropStatus.REGISTERED)
    harvest_started_on = models.DateField(null=True, blank=True)
    harvest_completed_on = models.DateField(null=True, blank=True)
    status_reason = models.CharField(max_length=500, blank=True)
    remarks = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "crop_registrations"
        ordering = ["-planting_date", "-id"]
        indexes = [
            models.Index(fields=["season", "status"], name="ix_crops_season_status"),
            models.Index(fields=["farmer", "season"], name="ix_crops_farmer_season"),
            models.Index(fields=["land", "season"], name="ix_crops_land_season"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(expected_harvest_date__gt=models.F("planting_date")), name="ck_crop_harvest_after"
            ),
        ]

    def __str__(self) -> str:
        return self.registration_number

    @property
    def is_open(self) -> bool:
        return self.status in OPEN_CROP_STATUSES


class CropStatusHistory(models.Model):
    crop = models.ForeignKey(CropRegistration, on_delete=models.CASCADE, related_name="status_history")
    from_status = models.CharField(max_length=12, choices=CropStatus.choices, blank=True)
    to_status = models.CharField(max_length=12, choices=CropStatus.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "crop_status_history"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.crop_id}: {self.from_status or '-'} -> {self.to_status}"
