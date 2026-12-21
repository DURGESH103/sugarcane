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
