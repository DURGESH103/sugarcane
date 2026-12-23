from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models

from apps.farmers.models import private_storage

gstin_validator = RegexValidator(
    r"^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", "Enter a valid 15-character GSTIN, for example 27AAAAA0000A1Z5."
)


def logo_path(instance, filename: str) -> str:
    return f"factory/{filename}"


class FactoryProfile(models.Model):
    """The factory's own details printed at the top of every report. One row (pk 1).

    Nothing is filled in by the system: until an administrator enters them, reports show only
    the name from ``FACTORY_NAME`` (or "SugarCane Connect")."""

    name = models.CharField(max_length=150, blank=True)
    address = models.CharField(max_length=300, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    email = models.EmailField(max_length=254, blank=True)
    gstin = models.CharField(max_length=15, blank=True, validators=[gstin_validator])
    logo = models.FileField(upload_to=logo_path, storage=private_storage, max_length=255, blank=True)
    logo_content_type = models.CharField(max_length=40, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "factory_profile"

    def __str__(self) -> str:
        return self.display_name

    @property
    def display_name(self) -> str:
        return self.name or settings.FACTORY_NAME or "SugarCane Connect"

    @classmethod
    def load(cls) -> "FactoryProfile":
        return cls.objects.filter(pk=1).first() or cls(pk=1)
