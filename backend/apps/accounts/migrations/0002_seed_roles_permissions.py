"""Seed the system roles and the Phase 1 permission catalog.

Data is inlined (not imported from constants) so this migration stays stable
when the catalog grows in later phases.
"""

from django.db import migrations

ROLES = [
    # code, name, portal, sort, description
    ("SUPER_ADMIN", "Super Admin", "ADMIN", 10, "Full control of the system, users and configuration."),
    ("FACTORY_MANAGER", "Factory Manager", "ADMIN", 20, "Oversees factory operations, approvals and reports."),
    ("REGISTRATION_OFFICER", "Registration Officer", "STAFF", 30, "Registers and verifies farmers, land and crops."),
    ("WEIGHBRIDGE_OPERATOR", "Weighbridge Operator", "STAFF", 40, "Records vehicle arrivals and weighments."),
    ("ACCOUNTS_MANAGER", "Accounts Manager", "STAFF", 50, "Approves rates, deductions and farmer payments."),
    ("ACCOUNTANT", "Accountant", "STAFF", 60, "Prepares payments, advances and ledgers."),
    ("FARMER", "Farmer", "FARMER", 70, "Registered cane grower using the farmer portal."),
]

PERMISSIONS = [
    # code, module, name, description
    ("users.view", "users", "View users", "See staff and farmer accounts."),
    ("users.create", "users", "Create users", "Create new accounts."),
    ("users.update", "users", "Edit users", "Change account details and roles."),
    ("users.deactivate", "users", "Activate / deactivate users", "Disable or re-enable sign-in for an account."),
    ("users.reset_password", "users", "Set temporary passwords", "Set a temporary password for another user."),
    ("users.manage_permissions", "users", "Manage user permission overrides", "Grant or deny individual permissions to a user."),
    ("roles.view", "roles", "View roles", "See roles and the permissions they grant."),
    ("roles.manage", "roles", "Manage role permissions", "Change which permissions a role grants."),
    ("audit.view", "audit", "View audit trail", "See the security and activity audit log."),
]

ROLE_PERMISSIONS = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "FACTORY_MANAGER": ["users.view", "roles.view", "audit.view"],
}


def seed(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Permission = apps.get_model("accounts", "Permission")
    RolePermission = apps.get_model("accounts", "RolePermission")
    roles = {}
    for code, name, portal, sort, description in ROLES:
        roles[code], _ = Role.objects.update_or_create(
            code=code,
            defaults={"name": name, "portal": portal, "sort_order": sort, "description": description, "is_system": True},
        )
    perms = {}
    for code, module, name, description in PERMISSIONS:
        perms[code], _ = Permission.objects.update_or_create(
            code=code, defaults={"module": module, "name": name, "description": description}
        )
    for role_code, codes in ROLE_PERMISSIONS.items():
        for code in codes:
            RolePermission.objects.get_or_create(role=roles[role_code], permission=perms[code])


def unseed(apps, schema_editor):
    Permission = apps.get_model("accounts", "Permission")
    Permission.objects.filter(code__in=[p[0] for p in PERMISSIONS]).delete()


class Migration(migrations.Migration):
    dependencies = [("accounts", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
