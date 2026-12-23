"""Phase 7 permission catalog: factory details for reports and notification channels.

Reports themselves reuse each module's view and export permissions."""

from django.db import migrations

PERMISSIONS = [
    (
        "settings.manage",
        "settings",
        "Manage system settings",
        "Edit the factory details printed on reports, choose SMS and email per notification event and see the message log.",
    ),
]

GRANTS = {
    "SUPER_ADMIN": ["settings.manage"],
    "FACTORY_MANAGER": ["settings.manage"],
}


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
    dependencies = [("accounts", "0008_support_permissions")]
    operations = [migrations.RunPython(seed, unseed)]
