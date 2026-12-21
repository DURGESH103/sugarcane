from django.conf import settings
from django.db import models


class NotificationCategory(models.TextChoices):
    SYSTEM = "SYSTEM", "System"
    ACCOUNT = "ACCOUNT", "Account"
    SECURITY = "SECURITY", "Security"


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
