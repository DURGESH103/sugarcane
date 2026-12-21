"""Phase 2 permission catalog: farmer management and locations, with default role grants."""

from django.db import migrations

PERMISSIONS = [
    # code, module, name, description
    ("farmers.view", "farmers", "View farmers", "Search and open farmer records (bank numbers stay masked)."),
    ("farmers.create", "farmers", "Add farmers", "Register farmers on their behalf."),
    ("farmers.update", "farmers", "Edit farmers", "Change farmer details, bank details and documents."),
    ("farmers.verify", "farmers", "Review registrations", "Check details and documents and mark registrations verified."),
    ("farmers.approve", "farmers", "Approve / reject registrations", "Give or refuse farmers access to the farmer portal."),
    ("farmers.suspend", "farmers", "Suspend / reactivate farmers", "Temporarily block or restore a farmer's access."),
    ("farmers.view_bank", "farmers", "View full bank details", "Reveal complete bank account numbers (each view is logged)."),
    ("farmers.import", "farmers", "Import farmers", "Bulk-load farmers from CSV or Excel files."),
    ("farmers.export", "farmers", "Export farmers", "Download farmer lists as CSV or Excel."),
    ("locations.manage", "locations", "Manage locations", "Add and edit talukas and villages."),
]

GRANTS = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "FACTORY_MANAGER": [
        "farmers.view", "farmers.approve", "farmers.suspend", "farmers.view_bank", "farmers.export", "locations.manage",
    ],
    "REGISTRATION_OFFICER": ["farmers.view", "farmers.create", "farmers.update", "farmers.verify", "farmers.import"],
    "ACCOUNTS_MANAGER": ["farmers.view", "farmers.view_bank", "farmers.export"],
    "ACCOUNTANT": ["farmers.view", "farmers.view_bank"],
    "WEIGHBRIDGE_OPERATOR": ["farmers.view"],
}  # fmt: skip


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
    dependencies = [("accounts", "0003_otp_for_unregistered_numbers")]
    operations = [migrations.RunPython(seed, unseed)]
