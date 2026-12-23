"""Factory (crushing) seasons such as 2026-27.

PLANNED ──open──► ACTIVE ──close──► CLOSED
                    ▲                  │
                    └──── reopen ──────┘

Only one season can be ACTIVE: ``active_flag`` is True for it and NULL for every other season, and
the column is unique (MySQL has no partial unique indexes). Seasons are never deleted.
"""

from django.core.validators import RegexValidator
from django.db import models

from apps.core.models import AuditedModel

season_code_validator = RegexValidator(r"^[A-Z0-9]{2,8}$", "Use 2 to 8 capital letters or digits, for example 2627.")


class SeasonStatus(models.TextChoices):
    PLANNED = "PLANNED", "Planned"
    ACTIVE = "ACTIVE", "Active"
    CLOSED = "CLOSED", "Closed"


class Season(AuditedModel):
    name = models.CharField(max_length=30, unique=True, help_text="For example 2026-27.")
    code = models.CharField(
        max_length=8,
        unique=True,
        validators=[season_code_validator],
        help_text="Short code used in delivery and crop numbers, for example 2627.",
    )
    start_date = models.DateField()
    end_date = models.DateField()
    status = models.CharField(max_length=8, choices=SeasonStatus.choices, default=SeasonStatus.PLANNED)
    active_flag = models.BooleanField(null=True, blank=True, unique=True, editable=False)
    opened_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    remarks = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "seasons"
        ordering = ["-start_date", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(end_date__gte=models.F("start_date")), name="ck_season_dates"),
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def is_closed(self) -> bool:
        return self.status == SeasonStatus.CLOSED

    @property
    def is_active(self) -> bool:
        return self.status == SeasonStatus.ACTIVE
