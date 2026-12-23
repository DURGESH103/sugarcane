"""Hectare and acre are standard units with exact sizes (1 acre = 0.40468564224 ha).

Local units such as bigha, kattha and dhur are not seeded: their size differs from district to
district, so the factory adds them with the size used in its area.
"""

from decimal import Decimal

from django.db import migrations

UNITS = [
    ("HECTARE", "Hectare", Decimal("1")),
    ("ACRE", "Acre", Decimal("0.4046856422")),
]


def seed(apps, schema_editor):
    AreaUnit = apps.get_model("land", "AreaUnit")
    for code, name, factor in UNITS:
        AreaUnit.objects.update_or_create(
            code=code, defaults={"name": name, "hectares_per_unit": factor, "is_system": True, "is_active": True}
        )


def unseed(apps, schema_editor):
    AreaUnit = apps.get_model("land", "AreaUnit")
    AreaUnit.objects.filter(code__in=[u[0] for u in UNITS], land_records__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [("land", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
