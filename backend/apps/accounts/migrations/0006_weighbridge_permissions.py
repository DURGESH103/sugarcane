"""Phase 4 permission catalog: weighbridge, with default role grants."""

from django.db import migrations

PERMISSIONS = [
    ("weighbridge.view", "weighbridge", "View weighments", "See weighments, devices, the weighbridge dashboard and reports."),
    ("weighbridge.weigh", "weighbridge", "Weigh vehicles", "Capture gross and tare weights, confirm and void weighments."),
    ("weighbridge.manual", "weighbridge", "Enter weights manually", "Type a weight when the weighbridge cannot be read (recorded as manual)."),
    ("weighbridge.correct_request", "weighbridge", "Request weight corrections", "Ask for a confirmed weight to be corrected."),
    ("weighbridge.correct_approve", "weighbridge", "Approve weight corrections", "Approve or reject corrections requested by others."),
    ("weighbridge.devices", "weighbridge", "Manage weighbridges", "Configure devices, issue agent keys and record calibrations."),
    ("weighbridge.export", "weighbridge", "Export weighments", "Download weighment lists and reports as CSV or Excel."),
]

GRANTS = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "FACTORY_MANAGER": ["weighbridge.view", "weighbridge.correct_approve", "weighbridge.devices", "weighbridge.export"],
    "WEIGHBRIDGE_OPERATOR": ["weighbridge.view", "weighbridge.weigh", "weighbridge.manual", "weighbridge.correct_request"],
    "ACCOUNTS_MANAGER": ["weighbridge.view", "weighbridge.export"],
    "ACCOUNTANT": ["weighbridge.view"],
    "REGISTRATION_OFFICER": ["weighbridge.view"],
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
    dependencies = [("accounts", "0005_procurement_permissions")]
    operations = [migrations.RunPython(seed, unseed)]
