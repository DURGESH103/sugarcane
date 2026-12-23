"""Role codes, portals and the permission catalog.

The catalog is seeded by migrations; when a later phase adds a module it adds its
permission codes here *and* in a new data migration.
"""

from django.db import models


class Portal(models.TextChoices):
    ADMIN = "ADMIN", "Administration"
    STAFF = "STAFF", "Staff"
    FARMER = "FARMER", "Farmer"


class RoleCode(models.TextChoices):
    SUPER_ADMIN = "SUPER_ADMIN", "Super Admin"
    FACTORY_MANAGER = "FACTORY_MANAGER", "Factory Manager"
    REGISTRATION_OFFICER = "REGISTRATION_OFFICER", "Registration Officer"
    WEIGHBRIDGE_OPERATOR = "WEIGHBRIDGE_OPERATOR", "Weighbridge Operator"
    ACCOUNTS_MANAGER = "ACCOUNTS_MANAGER", "Accounts Manager"
    ACCOUNTANT = "ACCOUNTANT", "Accountant"
    FARMER = "FARMER", "Farmer"


class Perm:
    USERS_VIEW = "users.view"
    USERS_CREATE = "users.create"
    USERS_UPDATE = "users.update"
    USERS_DEACTIVATE = "users.deactivate"
    USERS_RESET_PASSWORD = "users.reset_password"
    USERS_MANAGE_PERMISSIONS = "users.manage_permissions"
    ROLES_VIEW = "roles.view"
    ROLES_MANAGE = "roles.manage"
    AUDIT_VIEW = "audit.view"
    # Phase 2: farmer management
    FARMERS_VIEW = "farmers.view"
    FARMERS_CREATE = "farmers.create"
    FARMERS_UPDATE = "farmers.update"
    FARMERS_VERIFY = "farmers.verify"
    FARMERS_APPROVE = "farmers.approve"
    FARMERS_SUSPEND = "farmers.suspend"
    FARMERS_VIEW_BANK = "farmers.view_bank"
    FARMERS_IMPORT = "farmers.import"
    FARMERS_EXPORT = "farmers.export"
    LOCATIONS_MANAGE = "locations.manage"
    # Phase 3: land, crops and cane procurement
    LAND_VIEW = "land.view"
    LAND_MANAGE = "land.manage"
    SEASONS_MANAGE = "seasons.manage"
    VARIETIES_MANAGE = "varieties.manage"
    DELIVERIES_VIEW = "deliveries.view"
    DELIVERIES_CREATE = "deliveries.create"
    DELIVERIES_UPDATE = "deliveries.update"
    DELIVERIES_CANCEL = "deliveries.cancel"
    DELIVERIES_EXPORT = "deliveries.export"
    VEHICLES_MANAGE = "vehicles.manage"
    # Phase 4: weighbridge
    WEIGHBRIDGE_VIEW = "weighbridge.view"
    WEIGHBRIDGE_WEIGH = "weighbridge.weigh"
    WEIGHBRIDGE_MANUAL = "weighbridge.manual"
    WEIGHBRIDGE_CORRECT_REQUEST = "weighbridge.correct_request"
    WEIGHBRIDGE_CORRECT_APPROVE = "weighbridge.correct_approve"
    WEIGHBRIDGE_DEVICES = "weighbridge.devices"
    WEIGHBRIDGE_EXPORT = "weighbridge.export"
    # Phase 5: finance
    FINANCE_VIEW = "finance.view"
    FINANCE_RATES_MANAGE = "finance.rates_manage"
    FINANCE_RATES_APPROVE = "finance.rates_approve"
    FINANCE_ENTRIES_MANAGE = "finance.entries_manage"
    FINANCE_ENTRIES_APPROVE = "finance.entries_approve"
    FINANCE_PAYMENTS_PREPARE = "finance.payments_prepare"
    FINANCE_PAYMENTS_APPROVE = "finance.payments_approve"
    FINANCE_PAYMENTS_RECORD = "finance.payments_record"
    FINANCE_RECONCILE = "finance.reconcile"
    FINANCE_EXPORT = "finance.export"
    # Phase 6: farmer self-service
    COMPLAINTS_VIEW = "complaints.view"
    COMPLAINTS_MANAGE = "complaints.manage"
    PORTAL_MANAGE = "portal.manage"
    # Phase 7: reports, analytics and notifications (reports reuse each module's view/export codes)
    SETTINGS_MANAGE = "settings.manage"


# Portals each login screen accepts.
LOGIN_PORTALS = {
    "admin": {Portal.ADMIN},
    "staff": {Portal.ADMIN, Portal.STAFF},
    "farmer": {Portal.FARMER},
}


class OTPPurpose(models.TextChoices):
    LOGIN = "LOGIN", "Login"
    PASSWORD_RESET = "PASSWORD_RESET", "Password reset"
    REGISTRATION = "REGISTRATION", "Farmer registration"


class OTPChannel(models.TextChoices):
    SMS = "SMS", "SMS"
    EMAIL = "EMAIL", "Email"


class OTPStatus(models.TextChoices):
    ACTIVE = "ACTIVE", "Active"
    USED = "USED", "Used"
    LOCKED = "LOCKED", "Locked after too many attempts"
    SUPERSEDED = "SUPERSEDED", "Superseded by a newer code"


class OverrideEffect(models.TextChoices):
    ALLOW = "ALLOW", "Allow"
    DENY = "DENY", "Deny"
