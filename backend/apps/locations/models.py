"""Address hierarchy: State → District → Taluka → Village.

States and Maharashtra's districts are seeded by migration. Talukas and villages describe the
factory's cane catchment area and are imported from a CSV or added by staff.
"""

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

from apps.core.models import TimeStampedModel


class State(models.Model):
    code = models.CharField(max_length=4, unique=True)
    name = models.CharField(max_length=80, unique=True)
    is_union_territory = models.BooleanField(default=False)

    class Meta:
        db_table = "states"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class District(models.Model):
    state = models.ForeignKey(State, on_delete=models.PROTECT, related_name="districts")
    name = models.CharField(max_length=80)

    class Meta:
        db_table = "districts"
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["state", "name"], name="uq_district_state_name")]

    def __str__(self) -> str:
        return self.name


class Taluka(TimeStampedModel):
    district = models.ForeignKey(District, on_delete=models.PROTECT, related_name="talukas")
    name = models.CharField(max_length=80)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        db_table = "talukas"
        ordering = ["name"]
        constraints = [models.UniqueConstraint("district", Lower("name"), name="uq_taluka_district_name")]

    def __str__(self) -> str:
        return self.name


class Village(TimeStampedModel):
    taluka = models.ForeignKey(Taluka, on_delete=models.PROTECT, related_name="villages")
    name = models.CharField(max_length=100)
    pincode = models.CharField(max_length=6, blank=True)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        db_table = "villages"
        ordering = ["name"]
        constraints = [models.UniqueConstraint("taluka", Lower("name"), name="uq_village_taluka_name")]

    def __str__(self) -> str:
        return self.name

    @property
    def full_label(self) -> str:
        taluka = self.taluka
        return f"{self.name}, {taluka.name}, {taluka.district.name}"
