"""Seed Bihar's 38 districts (official names; the Champaran districts by their common English names)."""

from django.db import migrations

BIHAR_DISTRICTS = [
    "Araria",
    "Arwal",
    "Aurangabad",
    "Banka",
    "Begusarai",
    "Bhagalpur",
    "Bhojpur",
    "Buxar",
    "Darbhanga",
    "East Champaran",
    "Gaya",
    "Gopalganj",
    "Jamui",
    "Jehanabad",
    "Kaimur",
    "Katihar",
    "Khagaria",
    "Kishanganj",
    "Lakhisarai",
    "Madhepura",
    "Madhubani",
    "Munger",
    "Muzaffarpur",
    "Nalanda",
    "Nawada",
    "Patna",
    "Purnia",
    "Rohtas",
    "Saharsa",
    "Samastipur",
    "Saran",
    "Sheikhpura",
    "Sheohar",
    "Sitamarhi",
    "Siwan",
    "Supaul",
    "Vaishali",
    "West Champaran",
]


def seed(apps, schema_editor):
    State = apps.get_model("locations", "State")
    District = apps.get_model("locations", "District")
    bihar = State.objects.get(code="BR")
    for name in BIHAR_DISTRICTS:
        District.objects.get_or_create(state=bihar, name=name)


def unseed(apps, schema_editor):
    apps.get_model("locations", "District").objects.filter(state__code="BR", taluka__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [("locations", "0002_seed_states_and_districts")]

    operations = [migrations.RunPython(seed, unseed)]
