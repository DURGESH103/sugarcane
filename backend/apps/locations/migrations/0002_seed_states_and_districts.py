"""Seed India's states and union territories, and Maharashtra's districts.

District names follow the official renames: Ahilyanagar (Ahmednagar),
Chhatrapati Sambhajinagar (Aurangabad) and Dharashiv (Osmanabad).
"""

from django.db import migrations

STATES = [
    # code, name, union territory
    ("AP", "Andhra Pradesh", False),
    ("AR", "Arunachal Pradesh", False),
    ("AS", "Assam", False),
    ("BR", "Bihar", False),
    ("CG", "Chhattisgarh", False),
    ("GA", "Goa", False),
    ("GJ", "Gujarat", False),
    ("HR", "Haryana", False),
    ("HP", "Himachal Pradesh", False),
    ("JH", "Jharkhand", False),
    ("KA", "Karnataka", False),
    ("KL", "Kerala", False),
    ("MP", "Madhya Pradesh", False),
    ("MH", "Maharashtra", False),
    ("MN", "Manipur", False),
    ("ML", "Meghalaya", False),
    ("MZ", "Mizoram", False),
    ("NL", "Nagaland", False),
    ("OD", "Odisha", False),
    ("PB", "Punjab", False),
    ("RJ", "Rajasthan", False),
    ("SK", "Sikkim", False),
    ("TN", "Tamil Nadu", False),
    ("TS", "Telangana", False),
    ("TR", "Tripura", False),
    ("UP", "Uttar Pradesh", False),
    ("UK", "Uttarakhand", False),
    ("WB", "West Bengal", False),
    ("AN", "Andaman and Nicobar Islands", True),
    ("CH", "Chandigarh", True),
    ("DD", "Dadra and Nagar Haveli and Daman and Diu", True),
    ("DL", "Delhi", True),
    ("JK", "Jammu and Kashmir", True),
    ("LA", "Ladakh", True),
    ("LD", "Lakshadweep", True),
    ("PY", "Puducherry", True),
]

MAHARASHTRA_DISTRICTS = [
    "Ahilyanagar", "Akola", "Amravati", "Beed", "Bhandara", "Buldhana", "Chandrapur",
    "Chhatrapati Sambhajinagar", "Dharashiv", "Dhule", "Gadchiroli", "Gondia", "Hingoli", "Jalgaon",
    "Jalna", "Kolhapur", "Latur", "Mumbai City", "Mumbai Suburban", "Nagpur", "Nanded", "Nandurbar",
    "Nashik", "Palghar", "Parbhani", "Pune", "Raigad", "Ratnagiri", "Sangli", "Satara", "Sindhudurg",
    "Solapur", "Thane", "Wardha", "Washim", "Yavatmal",
]  # fmt: skip


def seed(apps, schema_editor):
    State = apps.get_model("locations", "State")
    District = apps.get_model("locations", "District")
    for code, name, is_ut in STATES:
        State.objects.update_or_create(code=code, defaults={"name": name, "is_union_territory": is_ut})
    maharashtra = State.objects.get(code="MH")
    for name in MAHARASHTRA_DISTRICTS:
        District.objects.get_or_create(state=maharashtra, name=name)


def unseed(apps, schema_editor):
    apps.get_model("locations", "District").objects.filter(state__code="MH", taluka__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [("locations", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
