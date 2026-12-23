"""Phase 3 permission catalog: land, crops, seasons and cane procurement, with default role grants."""

from django.db import migrations

PERMISSIONS = [
    # code, module, name, description
    ("land.view", "land", "View land and crops", "See farmers' land records, crop registrations and crop history."),
    ("land.manage", "land", "Manage land and crops", "Add and edit land records, register crops and record harvests."),
    ("seasons.manage", "seasons", "Manage seasons", "Add factory seasons and open, close or reopen them."),
    ("varieties.manage", "land", "Manage varieties and units", "Keep the list of cane varieties and land area units."),
    ("deliveries.view", "deliveries", "View deliveries", "See cane deliveries, the delivery dashboard and reports."),
    ("deliveries.create", "deliveries", "Register deliveries", "Register cane deliveries for approved farmers."),
    ("deliveries.update", "deliveries", "Handle deliveries", "Assign vehicles, record arrival and reject deliveries."),
    ("deliveries.cancel", "deliveries", "Cancel deliveries", "Cancel deliveries that were registered by mistake."),
    ("deliveries.export", "deliveries", "Export deliveries", "Download delivery lists and reports as CSV or Excel."),
    ("vehicles.manage", "deliveries", "Manage vehicles", "Add and edit vehicles and transporters."),
]

STAFF_ROLES = [
    "FACTORY_MANAGER", "REGISTRATION_OFFICER", "WEIGHBRIDGE_OPERATOR", "ACCOUNTS_MANAGER", "ACCOUNTANT",
]  # fmt: skip

GRANTS = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "FACTORY_MANAGER": ["seasons.manage", "varieties.manage", "deliveries.cancel", "deliveries.export", "vehicles.manage"],
    "REGISTRATION_OFFICER": ["land.manage"],
    "WEIGHBRIDGE_OPERATOR": ["deliveries.create", "deliveries.update", "vehicles.manage"],
    "ACCOUNTS_MANAGER": ["deliveries.export"],
}  # fmt: skip
for _role in STAFF_ROLES:
    GRANTS.setdefault(_role, [])
    GRANTS[_role] = ["land.view", "deliveries.view", *GRANTS[_role]]


def seed(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    RolePermission = apps.get_model("accounts", "RolePermission")
    perms = {}
    for code, module, name, description in PERMISSIONS:
        perms[code], _ = Permission.objects.update_or_create(
            code=code, defaults={"module": module, "name": name, "description": description}
        )
    for role_code, codes in GRANTS.items():
        role = Role.objects.filter(code=role_code).first()
        if role is None:
            continue
        for code in codes:
            RolePermission.objects.get_or_create(role=role, permission=perms[code])


def unseed(apps, schema_editor):
    apps.get_model("accounts", "Permission").objects.filter(code__in=[p[0] for p in PERMISSIONS]).delete()


class Migration(migrations.Migration):
    dependencies = [("accounts", "0004_farmer_permissions")]
    operations = [migrations.RunPython(seed, unseed)]
