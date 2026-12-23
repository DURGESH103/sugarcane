"""Phase 5 permission catalog: farmer finance, with default role grants (two people per money step)."""

from django.db import migrations

PERMISSIONS = [
    ("finance.view", "finance", "View finance", "See rates, ledgers, payments and finance reports."),
    ("finance.rates_manage", "finance", "Prepare cane rates", "Draft cane rates and send them for approval."),
    ("finance.rates_approve", "finance", "Approve cane rates", "Approve, reject or withdraw cane rates prepared by others."),
    ("finance.entries_manage", "finance", "Record advances and deductions", "Record advances, deductions and adjustments for approval."),
    ("finance.entries_approve", "finance", "Approve advances and deductions", "Approve, reject or reverse advances, deductions and adjustments; keep deduction categories."),
    ("finance.payments_prepare", "finance", "Prepare payments", "Post cane credits and prepare farmer payments."),
    ("finance.payments_approve", "finance", "Approve payments", "Approve payments prepared by others and reverse paid payments."),
    ("finance.payments_record", "finance", "Record bank results", "Download bank files and record payments as paid or failed."),
    ("finance.reconcile", "finance", "Reconcile payments", "Match paid payments with bank statements."),
    ("finance.export", "finance", "Export finance data", "Download finance lists and reports."),
]

GRANTS = {
    "SUPER_ADMIN": [p[0] for p in PERMISSIONS],
    "FACTORY_MANAGER": ["finance.view", "finance.rates_approve", "finance.export"],
    "ACCOUNTS_MANAGER": [
        "finance.view", "finance.rates_manage", "finance.entries_approve", "finance.payments_approve", "finance.reconcile", "finance.export",
    ],
    "ACCOUNTANT": ["finance.view", "finance.entries_manage", "finance.payments_prepare", "finance.payments_record", "finance.reconcile"],
}  # fmt: skip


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
    dependencies = [("accounts", "0006_weighbridge_permissions")]
    operations = [migrations.RunPython(seed, unseed)]
