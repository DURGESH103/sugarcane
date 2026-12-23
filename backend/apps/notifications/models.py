from django.conf import settings
from django.db import models


class NotificationCategory(models.TextChoices):
    SYSTEM = "SYSTEM", "System"
    ACCOUNT = "ACCOUNT", "Account"
    SECURITY = "SECURITY", "Security"
    FARMER = "FARMER", "Registration"
    DELIVERY = "DELIVERY", "Cane delivery"
    PAYMENT = "PAYMENT", "Payment"
    SUPPORT = "SUPPORT", "Help and complaints"


class Notification(models.Model):
    """An in-app notification addressed to one user."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    category = models.CharField(
        max_length=20, choices=NotificationCategory.choices, default=NotificationCategory.SYSTEM
    )
    title = models.CharField(max_length=150)
    body = models.CharField(max_length=500, blank=True)
    link = models.CharField(max_length=255, blank=True, help_text="In-app route to open, e.g. /profile")
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "notifications"
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "read_at"], name="ix_notification_user_read")]

    def __str__(self) -> str:
        return self.title


class NotificationEvent(models.TextChoices):
    """Business events that tell people something happened. In-app notices are always sent;
    SMS and email are switched per event by an administrator (NotificationSetting)."""

    REGISTRATION_SUBMITTED = "REGISTRATION_SUBMITTED", "Registration submitted"
    REGISTRATION_APPROVED = "REGISTRATION_APPROVED", "Registration approved"
    REGISTRATION_REJECTED = "REGISTRATION_REJECTED", "Registration rejected"
    DELIVERY_RECORDED = "DELIVERY_RECORDED", "Cane delivery recorded"
    DELIVERY_WEIGHED = "DELIVERY_WEIGHED", "Cane delivery weighed"
    PAYMENT_APPROVED = "PAYMENT_APPROVED", "Payment approved"
    PAYMENT_PAID = "PAYMENT_PAID", "Payment processed"
    PAYMENT_FAILED = "PAYMENT_FAILED", "Payment failed"
    COMPLAINT_UPDATED = "COMPLAINT_UPDATED", "Complaint updated"
    COMPLAINT_RESOLVED = "COMPLAINT_RESOLVED", "Complaint resolved"
    CHANGE_REQUEST_DECIDED = "CHANGE_REQUEST_DECIDED", "Profile change request decided"


class NotificationSetting(models.Model):
    """Which outside channels an event uses. A missing row means the event's built-in default."""

    event = models.CharField(max_length=40, choices=NotificationEvent.choices, unique=True)
    sms_enabled = models.BooleanField(default=False)
    email_enabled = models.BooleanField(default=False)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "notification_settings"
        ordering = ["event"]

    def __str__(self) -> str:
        return self.event


class DeliveryChannel(models.TextChoices):
    SMS = "SMS", "SMS"
    EMAIL = "EMAIL", "Email"


class DeliveryStatus(models.TextChoices):
    QUEUED = "QUEUED", "Waiting to be sent"
    SENT = "SENT", "Sent"
    FAILED = "FAILED", "Failed"


class NotificationDelivery(models.Model):
    """One SMS or email for an event, sent by a background task and kept as a delivery log.

    One-time sign-in codes are never stored here: they are sent directly and only their purpose
    is logged."""

    event = models.CharField(max_length=40, choices=NotificationEvent.choices)
    channel = models.CharField(max_length=5, choices=DeliveryChannel.choices)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    destination = models.CharField(max_length=254, help_text="Mobile number or email address.")
    subject = models.CharField(max_length=200, blank=True)
    body = models.TextField(max_length=2000)
    #: Values for the provider's registered (DLT) SMS template, in the template's order.
    template_values = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=6, choices=DeliveryStatus.choices, default=DeliveryStatus.QUEUED)
    attempts = models.PositiveSmallIntegerField(default=0)
    last_error = models.CharField(max_length=300, blank=True)
    provider_reference = models.CharField(max_length=100, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "notification_deliveries"
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["status", "created_at"], name="ix_delivery_status_created")]

    def __str__(self) -> str:
        return f"{self.channel} {self.event} → {self.destination}"
