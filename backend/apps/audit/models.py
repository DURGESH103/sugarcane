from django.conf import settings
from django.db import models


class AuditAction(models.TextChoices):
    LOGIN = "AUTH_LOGIN", "Signed in"
    LOGIN_FAILED = "AUTH_LOGIN_FAILED", "Failed sign-in"
    ACCOUNT_LOCKED = "AUTH_ACCOUNT_LOCKED", "Account locked"
    LOGOUT = "AUTH_LOGOUT", "Signed out"
    OTP_REQUESTED = "AUTH_OTP_REQUESTED", "Verification code requested"
    OTP_FAILED = "AUTH_OTP_FAILED", "Verification code rejected"
    PASSWORD_RESET = "AUTH_PASSWORD_RESET", "Password reset"
    PASSWORD_CHANGED = "AUTH_PASSWORD_CHANGED", "Password changed"
    TOKEN_REUSE = "AUTH_TOKEN_REUSE", "Revoked session token reused"
    PROFILE_UPDATED = "USER_PROFILE_UPDATED", "Profile updated"
    USER_CREATED = "USER_CREATED", "User created"
    USER_UPDATED = "USER_UPDATED", "User updated"
    USER_ACTIVATED = "USER_ACTIVATED", "User activated"
    USER_DEACTIVATED = "USER_DEACTIVATED", "User deactivated"
    USER_PASSWORD_SET_BY_ADMIN = "USER_PASSWORD_SET_BY_ADMIN", "Password set by administrator"
    USER_PERMISSIONS_UPDATED = "USER_PERMISSIONS_UPDATED", "User permission overrides updated"
    ROLE_PERMISSIONS_UPDATED = "ROLE_PERMISSIONS_UPDATED", "Role permissions updated"
    # Phase 2: farmers and locations
    FARMER_REGISTERED = "FARMER_REGISTERED", "Farmer self-registered"
    FARMER_CREATED = "FARMER_CREATED", "Farmer added by staff"
    FARMER_UPDATED = "FARMER_UPDATED", "Farmer details updated"
    FARMER_VERIFIED = "FARMER_VERIFIED", "Farmer registration verified"
    FARMER_APPROVED = "FARMER_APPROVED", "Farmer approved"
    FARMER_REJECTED = "FARMER_REJECTED", "Farmer registration rejected"
    FARMER_SUSPENDED = "FARMER_SUSPENDED", "Farmer suspended"
    FARMER_REACTIVATED = "FARMER_REACTIVATED", "Farmer reactivated"
    FARMER_DUPLICATES_CLEARED = "FARMER_DUPLICATES_CLEARED", "Possible duplicates reviewed"
    FARMER_BANK_UPDATED = "FARMER_BANK_UPDATED", "Farmer bank details changed"
    FARMER_BANK_VERIFIED = "FARMER_BANK_VERIFIED", "Farmer bank details verified"
    FARMER_BANK_REVEALED = "FARMER_BANK_REVEALED", "Full bank account number viewed"
    FARMER_DOCUMENT_UPLOADED = "FARMER_DOCUMENT_UPLOADED", "Farmer document uploaded"
    FARMER_DOCUMENT_REVIEWED = "FARMER_DOCUMENT_REVIEWED", "Farmer document reviewed"
    FARMER_DOCUMENT_VIEWED = "FARMER_DOCUMENT_VIEWED", "Farmer document opened"
    FARMERS_IMPORTED = "FARMERS_IMPORTED", "Farmers imported"
    FARMERS_EXPORTED = "FARMERS_EXPORTED", "Farmers exported"
    LOCATION_CREATED = "LOCATION_CREATED", "Location added"
    LOCATION_UPDATED = "LOCATION_UPDATED", "Location changed"


class AuditLog(models.Model):
    """Append-only record of security-relevant and business-relevant actions."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True, help_text="Snapshot of who acted.")
    action = models.CharField(max_length=40, choices=AuditAction.choices, db_index=True)
    entity_type = models.CharField(max_length=60, blank=True)
    entity_id = models.CharField(max_length=40, blank=True)
    entity_label = models.CharField(max_length=200, blank=True)
    changes = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True)
    request_id = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "audit_logs"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["entity_type", "entity_id"], name="ix_audit_entity"),
            models.Index(fields=["actor", "created_at"], name="ix_audit_actor_time"),
        ]

    def __str__(self) -> str:
        return f"{self.action} by {self.actor_label or 'system'}"

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise RuntimeError("Audit log entries are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("Audit log entries cannot be deleted.")
