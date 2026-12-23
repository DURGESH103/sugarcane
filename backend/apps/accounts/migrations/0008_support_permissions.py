"""Phase 6 permission catalog: complaints and farmer portal help content."""

from django.db import migrations

PERMISSIONS = [
    ("complaints.view", "support", "View complaints", "See farmers' complaints and the factory's help content."),
    ("complaints.manage", "support", "Handle complaints", "Reply to complaints, add internal notes, assign and resolve them."),
    ("portal.manage", "support", "Manage farmer help content", "Edit the factory contact details and help questions shown to farmers."),
]

GRANTS = {
    "SUPER_ADMIN": ["complaints.view", "complaints.manage", "portal.manage"],
    "FACTORY_MANAGER": ["complaints.view", "complaints.manage", "portal.manage"],
    "REGISTRATION_OFFICER": ["complaints.view", "complaints.manage"],
    "ACCOUNTS_MANAGER": ["complaints.view", "complaints.manage"],
    "ACCOUNTANT": ["complaints.view"],
    "WEIGHBRIDGE_OPERATOR": ["complaints.view"],
}


def seed(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    RolePermission = apps.get_model("accounts", "RolePermission")
    perms = {}
    for code, module, name, description in PERMISSIONS:
        perms[code], _ = Permission.objects.update_or_create(code=code, defaults={"module": module, "name": name, "description": description})
    for role_code, codes in GRANTS.items():
        role = Role.objects.filter(code=role_code).first()
        if role is None:
            continue
        for code in codes:
            RolePermission.objects.get_or_create(role=role, permission=perms[code])


def unseed(apps, schema_editor):
    apps.get_model("accounts", "Permission").objects.filter(code__in=[p[0] for p in PERMISSIONS]).delete()


class Migration(migrations.Migration):
    dependencies = [("accounts", "0007_finance_permissions")]
    operations = [migrations.RunPython(seed, unseed)]
