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
    # Phase 3: land, crops and cane procurement
    SEASON_CREATED = "SEASON_CREATED", "Season added"
    SEASON_UPDATED = "SEASON_UPDATED", "Season changed"
    SEASON_STATUS_CHANGED = "SEASON_STATUS_CHANGED", "Season opened or closed"
    MASTER_CREATED = "MASTER_CREATED", "Master record added"
    MASTER_UPDATED = "MASTER_UPDATED", "Master record changed"
    LAND_CREATED = "LAND_CREATED", "Land record added"
    LAND_UPDATED = "LAND_UPDATED", "Land record changed"
    LAND_ARCHIVED = "LAND_ARCHIVED", "Land record archived"
    LAND_RESTORED = "LAND_RESTORED", "Land record restored"
    CROP_REGISTERED = "CROP_REGISTERED", "Crop registered"
    CROP_UPDATED = "CROP_UPDATED", "Crop details changed"
    CROP_STATUS_CHANGED = "CROP_STATUS_CHANGED", "Crop status changed"
    DELIVERY_CREATED = "DELIVERY_CREATED", "Cane delivery registered"
    DELIVERY_UPDATED = "DELIVERY_UPDATED", "Cane delivery details changed"
    DELIVERY_VEHICLE_ASSIGNED = "DELIVERY_VEHICLE_ASSIGNED", "Vehicle assigned to delivery"
    DELIVERY_ARRIVED = "DELIVERY_ARRIVED", "Cane arrival recorded"
    DELIVERY_REJECTED = "DELIVERY_REJECTED", "Cane delivery rejected"
    DELIVERY_CANCELLED = "DELIVERY_CANCELLED", "Cane delivery cancelled"
    DELIVERY_RECEIPT_PRINTED = "DELIVERY_RECEIPT_PRINTED", "Delivery receipt printed"
    DELIVERIES_EXPORTED = "DELIVERIES_EXPORTED", "Deliveries exported"
    # Phase 4: weighbridge
    DEVICE_CREATED = "DEVICE_CREATED", "Weighbridge device added"
    DEVICE_UPDATED = "DEVICE_UPDATED", "Weighbridge device changed"
    DEVICE_KEY_ISSUED = "DEVICE_KEY_ISSUED", "Weighbridge device key issued"
    DEVICE_CALIBRATED = "DEVICE_CALIBRATED", "Weighbridge calibration recorded"
    WEIGHMENT_GROSS = "WEIGHMENT_GROSS", "Gross weight captured"
    WEIGHMENT_TARE = "WEIGHMENT_TARE", "Tare weight captured"
    WEIGHMENT_CONFIRMED = "WEIGHMENT_CONFIRMED", "Weighment confirmed"
    WEIGHMENT_VOIDED = "WEIGHMENT_VOIDED", "Weighment voided"
    WEIGHMENT_SLIP_PRINTED = "WEIGHMENT_SLIP_PRINTED", "Weighment slip printed"
    CORRECTION_REQUESTED = "CORRECTION_REQUESTED", "Weight correction requested"
    CORRECTION_APPROVED = "CORRECTION_APPROVED", "Weight correction approved"
    CORRECTION_REJECTED = "CORRECTION_REJECTED", "Weight correction rejected"
    WEIGHMENTS_EXPORTED = "WEIGHMENTS_EXPORTED", "Weighments exported"
    # Phase 5: finance
    RATE_CREATED = "RATE_CREATED", "Cane rate drafted"
    RATE_UPDATED = "RATE_UPDATED", "Cane rate draft changed"
    RATE_SUBMITTED = "RATE_SUBMITTED", "Cane rate sent for approval"
    RATE_APPROVED = "RATE_APPROVED", "Cane rate approved"
    RATE_REJECTED = "RATE_REJECTED", "Cane rate rejected"
    RATE_WITHDRAWN = "RATE_WITHDRAWN", "Cane rate withdrawn"
    CANE_CREDITS_POSTED = "CANE_CREDITS_POSTED", "Cane credits posted"
    FINANCE_ENTRY_CREATED = "FINANCE_ENTRY_CREATED", "Advance, deduction or adjustment recorded"
    FINANCE_ENTRY_APPROVED = "FINANCE_ENTRY_APPROVED", "Advance, deduction or adjustment approved"
    FINANCE_ENTRY_REJECTED = "FINANCE_ENTRY_REJECTED", "Advance, deduction or adjustment rejected"
    FINANCE_ENTRY_CANCELLED = "FINANCE_ENTRY_CANCELLED", "Advance, deduction or adjustment cancelled"
    FINANCE_ENTRY_REVERSED = "FINANCE_ENTRY_REVERSED", "Advance, deduction or adjustment reversed"
    DEDUCTION_CATEGORY_SAVED = "DEDUCTION_CATEGORY_SAVED", "Deduction category saved"
    PAYMENT_PREPARED = "PAYMENT_PREPARED", "Payment prepared"
    PAYMENT_APPROVED = "PAYMENT_APPROVED", "Payment approved"
    PAYMENT_PAID = "PAYMENT_PAID", "Payment recorded as paid"
    PAYMENT_FAILED = "PAYMENT_FAILED", "Payment failed"
    PAYMENT_CANCELLED = "PAYMENT_CANCELLED", "Payment cancelled"
    PAYMENT_REVERSED = "PAYMENT_REVERSED", "Payment reversed"
    PAYMENT_RECONCILED = "PAYMENT_RECONCILED", "Payment reconciled"
    PAYMENT_RECEIPT_PRINTED = "PAYMENT_RECEIPT_PRINTED", "Payment receipt printed"
    BANK_FILE_EXPORTED = "BANK_FILE_EXPORTED", "Bank payment file exported"
    FINANCE_EXPORTED = "FINANCE_EXPORTED", "Finance report exported"
    # Phase 6: farmer self-service
    CHANGE_REQUESTED = "CHANGE_REQUESTED", "Profile change requested"
    CHANGE_APPROVED = "CHANGE_APPROVED", "Profile change approved"
    CHANGE_REJECTED = "CHANGE_REJECTED", "Profile change rejected"
    CHANGE_CANCELLED = "CHANGE_CANCELLED", "Profile change request cancelled"
    COMPLAINT_CREATED = "COMPLAINT_CREATED", "Complaint raised"
    COMPLAINT_UPDATED = "COMPLAINT_UPDATED", "Complaint updated"
    PORTAL_CONTENT_SAVED = "PORTAL_CONTENT_SAVED", "Farmer portal help content changed"
    STATEMENT_DOWNLOADED = "STATEMENT_DOWNLOADED", "Farmer statement downloaded"
    # Phase 7: reports, analytics and notifications
    REPORT_EXPORTED = "REPORT_EXPORTED", "Report exported"
    FACTORY_PROFILE_SAVED = "FACTORY_PROFILE_SAVED", "Factory details for reports changed"
    NOTIFICATION_SETTINGS_SAVED = "NOTIFICATION_SETTINGS_SAVED", "Notification channels changed"
    NOTIFICATION_RETRIED = "NOTIFICATION_RETRIED", "Failed message sent again"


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
