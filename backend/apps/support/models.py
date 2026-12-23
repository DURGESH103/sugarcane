"""Complaints raised by farmers, the factory's contact details, and help questions.

Complaint status:
OPEN ──staff──► IN_PROGRESS ──► RESOLVED ──farmer confirms / time passes──► CLOSED
  ▲                                │
  └──── farmer reopens (within the reopen window) ┘
"""

import uuid
from pathlib import Path

from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel
from apps.farmers.models import private_storage


class ComplaintCategory(models.TextChoices):
    PAYMENT = "PAYMENT", "Payment"
    WEIGHMENT = "WEIGHMENT", "Weighment"
    DELIVERY = "DELIVERY", "Delivery"
    PROFILE = "PROFILE", "Registration or profile"
    LAND = "LAND", "Land or crop"
    OTHER = "OTHER", "Other"


class ComplaintStatus(models.TextChoices):
    OPEN = "OPEN", "Open"
    IN_PROGRESS = "IN_PROGRESS", "Being looked into"
    RESOLVED = "RESOLVED", "Resolved"
    CLOSED = "CLOSED", "Closed"


OPEN_STATUSES = (ComplaintStatus.OPEN, ComplaintStatus.IN_PROGRESS)


class Complaint(TimeStampedModel):
    number = models.CharField(max_length=30, unique=True)
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="complaints")
    category = models.CharField(max_length=10, choices=ComplaintCategory.choices)
    subject = models.CharField(max_length=150)
    description = models.TextField(max_length=3000)
    delivery = models.ForeignKey(
        "procurement.CaneDelivery", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    payment = models.ForeignKey("finance.Payment", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=12, choices=ComplaintStatus.choices, default=ComplaintStatus.OPEN)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    reopen_count = models.PositiveSmallIntegerField(default=0)
    last_activity_at = models.DateTimeField(db_index=True)
    #: Set when staff write, cleared when the farmer opens the complaint.
    unread_by_farmer = models.BooleanField(default=False)
    #: Set when the farmer writes, cleared when staff open it.
    unread_by_staff = models.BooleanField(default=True)

    class Meta:
        db_table = "complaints"
        ordering = ["-last_activity_at", "-id"]
        indexes = [models.Index(fields=["status", "last_activity_at"], name="ix_complaint_status")]

    def __str__(self) -> str:
        return self.number


class ComplaintMessage(models.Model):
    complaint = models.ForeignKey(Complaint, on_delete=models.PROTECT, related_name="messages")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    author_label = models.CharField(max_length=200)
    from_farmer = models.BooleanField(default=False)
    #: Staff-only note, never shown to the farmer.
    internal = models.BooleanField(default=False)
    body = models.TextField(max_length=3000, blank=True)
    status_change = models.CharField(max_length=12, choices=ComplaintStatus.choices, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "complaint_messages"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.complaint_id}: {self.author_label}"


def attachment_path(instance: "ComplaintAttachment", filename: str) -> str:
    return f"complaints/{instance.complaint_id}/{uuid.uuid4().hex}{Path(filename).suffix.lower()}"


class ComplaintAttachment(models.Model):
    complaint = models.ForeignKey(Complaint, on_delete=models.PROTECT, related_name="attachments")
    message = models.ForeignKey(
        ComplaintMessage, null=True, blank=True, on_delete=models.PROTECT, related_name="attachments"
    )
    file = models.FileField(upload_to=attachment_path, storage=private_storage, max_length=255)
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=60)
    size = models.PositiveIntegerField()
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "complaint_attachments"
        ordering = ["id"]

    def __str__(self) -> str:
        return self.original_name


class PortalContact(models.Model):
    """The factory's contact details shown to farmers. One row, edited by an administrator."""

    phone = models.CharField(max_length=30, blank=True)
    alternate_phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=300, blank=True)
    office_hours = models.CharField(max_length=200, blank=True)
    notes = models.CharField(max_length=500, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "portal_contact"

    def __str__(self) -> str:
        return "Factory contact details"

    @classmethod
    def load(cls) -> "PortalContact":
        return cls.objects.get_or_create(pk=1)[0]


class FAQ(TimeStampedModel):
    question = models.CharField(max_length=200)
    answer = models.TextField(max_length=3000)
    order = models.PositiveSmallIntegerField(default=100)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "portal_faqs"
        ordering = ["order", "id"]

    def __str__(self) -> str:
        return self.question
