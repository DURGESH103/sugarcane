"""Farmers, their bank account, documents and registration history."""

import uuid
from pathlib import Path

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import models

from apps.accounts.validators import mobile_validator
from apps.core.models import TimeStampedModel


class FarmerStatus(models.TextChoices):
    PENDING = "PENDING", "Pending review"
    VERIFIED = "VERIFIED", "Verified, awaiting approval"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"
    SUSPENDED = "SUSPENDED", "Suspended"


#: Statuses of applications that have not been decided yet.
OPEN_STATUSES = (FarmerStatus.PENDING, FarmerStatus.VERIFIED)


class RegistrationSource(models.TextChoices):
    SELF = "SELF", "Self-registration"
    STAFF = "STAFF", "Added by staff"
    IMPORT = "IMPORT", "Imported"


class RelationType(models.TextChoices):
    FATHER = "FATHER", "Father"
    HUSBAND = "HUSBAND", "Husband"


class Gender(models.TextChoices):
    MALE = "MALE", "Male"
    FEMALE = "FEMALE", "Female"
    OTHER = "OTHER", "Other"


class DocumentType(models.TextChoices):
    ID_PROOF = "ID_PROOF", "Identity proof"
    BANK_PROOF = "BANK_PROOF", "Bank passbook or cancelled cheque"
    PHOTO = "PHOTO", "Photograph"
    OTHER = "OTHER", "Other supporting document"


#: Documents an application needs (verified) before it can be approved.
REQUIRED_DOCUMENTS = (DocumentType.ID_PROOF, DocumentType.BANK_PROOF)


class DocumentStatus(models.TextChoices):
    PENDING = "PENDING", "Awaiting review"
    VERIFIED = "VERIFIED", "Verified"
    REJECTED = "REJECTED", "Rejected"


class NumberSequence(models.Model):
    """Gap-tolerant counters for human-readable numbers, incremented under a row lock."""

    name = models.CharField(max_length=40, unique=True)
    last_value = models.PositiveBigIntegerField(default=0)

    class Meta:
        db_table = "number_sequences"

    def __str__(self) -> str:
        return f"{self.name}={self.last_value}"


class Farmer(TimeStampedModel):
    farmer_code = models.CharField(
        max_length=20, unique=True, null=True, blank=True, help_text="Assigned on approval, e.g. SCF-000123."
    )
    application_ref = models.CharField(max_length=20, unique=True, help_text="e.g. APP-2026-000045")
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="farmer_profile"
    )

    full_name = models.CharField(max_length=150)
    relation_type = models.CharField(max_length=10, choices=RelationType.choices, default=RelationType.FATHER)
    relative_name = models.CharField(max_length=150, help_text="Father's or husband's name.")
    name_key = models.CharField(max_length=150, db_index=True, help_text="Normalised name for duplicate search.")
    mobile = models.CharField(max_length=10, validators=[mobile_validator], db_index=True)
    # Equal to ``mobile`` while the record is live and NULL once rejected, so the unique index
    # allows a new application from a rejected applicant (MySQL has no partial indexes).
    active_mobile = models.CharField(max_length=10, unique=True, null=True, blank=True, editable=False)
    email = models.EmailField(max_length=254, blank=True)
    date_of_birth = models.DateField(null=True, blank=True)
    gender = models.CharField(max_length=10, choices=Gender.choices, blank=True)

    address_line = models.CharField(max_length=255, help_text="House, street or locality.")
    village = models.ForeignKey("locations.Village", on_delete=models.PROTECT, related_name="farmers")
    pincode = models.CharField(max_length=6)

    status = models.CharField(max_length=12, choices=FarmerStatus.choices, default=FarmerStatus.PENDING)
    source = models.CharField(max_length=10, choices=RegistrationSource.choices)
    is_mobile_verified = models.BooleanField(default=False)
    registered_at = models.DateTimeField(db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    status_reason = models.CharField(max_length=500, blank=True, help_text="Reason for rejection or suspension.")

    # Possible duplicates found by the soft checks, and the review that cleared them.
    possible_duplicate_ids = models.JSONField(default=list, blank=True)
    duplicates_cleared_ids = models.JSONField(default=list, blank=True)
    duplicates_cleared_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    duplicates_cleared_at = models.DateTimeField(null=True, blank=True)
    duplicates_remark = models.CharField(max_length=500, blank=True)
    needs_duplicate_review = models.BooleanField(default=False, db_index=True)

    class Meta:
        db_table = "farmers"
        ordering = ["-registered_at", "-id"]
        indexes = [
            models.Index(fields=["status", "registered_at"], name="ix_farmers_status_registered"),
            models.Index(fields=["village", "status"], name="ix_farmers_village_status"),
        ]

    def __str__(self) -> str:
        return f"{self.full_name} ({self.farmer_code or self.application_ref})"

    @property
    def has_unreviewed_duplicates(self) -> bool:
        return bool(set(self.possible_duplicate_ids) - set(self.duplicates_cleared_ids))

    def save(self, *args, **kwargs):
        self.needs_duplicate_review = self.has_unreviewed_duplicates
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "needs_duplicate_review" not in update_fields:
            kwargs["update_fields"] = [*update_fields, "needs_duplicate_review"]
        super().save(*args, **kwargs)


class FarmerBankAccount(TimeStampedModel):
    farmer = models.OneToOneField(Farmer, on_delete=models.CASCADE, related_name="bank_account")
    account_holder_name = models.CharField(max_length=150)
    account_number_encrypted = models.TextField()
    account_last4 = models.CharField(max_length=4)
    account_fingerprint = models.CharField(max_length=64, db_index=True)
    # Fingerprint while the farmer record is live, NULL once rejected (see Farmer.active_mobile).
    active_fingerprint = models.CharField(max_length=64, unique=True, null=True, blank=True, editable=False)
    ifsc = models.CharField(max_length=11)
    bank_name = models.CharField(max_length=120)
    branch_name = models.CharField(max_length=120, blank=True)
    is_verified = models.BooleanField(default=False)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        db_table = "farmer_bank_accounts"

    def __str__(self) -> str:
        return f"{self.bank_name} ••••{self.account_last4}"

    @property
    def masked_number(self) -> str:
        return f"XXXXXX{self.account_last4}"


def private_storage():
    """Storage for personal documents, outside the public media folder (resolved per call for tests)."""
    return FileSystemStorage(location=settings.PRIVATE_MEDIA_ROOT, base_url=None)


def document_path(instance: "FarmerDocument", filename: str) -> str:
    ext = Path(filename).suffix.lower()
    return f"farmers/{instance.farmer_id}/{uuid.uuid4().hex}{ext}"


class FarmerDocument(TimeStampedModel):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE, related_name="documents")
    doc_type = models.CharField(max_length=12, choices=DocumentType.choices)
    file = models.FileField(upload_to=document_path, storage=private_storage, max_length=255)
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=60)
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)
    status = models.CharField(max_length=10, choices=DocumentStatus.choices, default=DocumentStatus.PENDING)
    remarks = models.CharField(max_length=500, blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "farmer_documents"
        ordering = ["doc_type", "-created_at"]
        indexes = [models.Index(fields=["status", "created_at"], name="ix_farmer_docs_status")]

    def __str__(self) -> str:
        return f"{self.get_doc_type_display()} for farmer {self.farmer_id}"


class FarmerStatusHistory(models.Model):
    farmer = models.ForeignKey(Farmer, on_delete=models.CASCADE, related_name="status_history")
    from_status = models.CharField(max_length=12, choices=FarmerStatus.choices, blank=True)
    to_status = models.CharField(max_length=12, choices=FarmerStatus.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "farmer_status_history"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.farmer_id}: {self.from_status or '-'} → {self.to_status}"


class ChangeRequestStatus(models.TextChoices):
    PENDING = "PENDING", "Waiting for review"
    APPROVED = "APPROVED", "Approved and applied"
    REJECTED = "REJECTED", "Rejected"
    CANCELLED = "CANCELLED", "Cancelled by the farmer"


class ProfileChangeRequest(TimeStampedModel):
    """A farmer asks to change verified details; staff review it before anything changes.

    New bank account numbers are stored encrypted, never in ``changes``.
    """

    number = models.CharField(max_length=30, unique=True)
    farmer = models.ForeignKey(Farmer, on_delete=models.PROTECT, related_name="change_requests")
    #: New values of personal and address fields (village as its id).
    changes = models.JSONField(default=dict, blank=True)
    #: Values at the time of the request, for the reviewer.
    current = models.JSONField(default=dict, blank=True)
    #: New bank details without the account number: holder, IFSC, bank, branch, last4.
    bank_details = models.JSONField(default=dict, blank=True)
    bank_account_encrypted = models.TextField(blank=True)
    reason = models.CharField(max_length=500)
    document = models.ForeignKey(
        FarmerDocument, null=True, blank=True, on_delete=models.PROTECT, related_name="change_requests"
    )
    status = models.CharField(max_length=10, choices=ChangeRequestStatus.choices, default=ChangeRequestStatus.PENDING)
    #: Farmer id while pending: one open request per farmer.
    pending_key = models.PositiveBigIntegerField(unique=True, null=True, blank=True, editable=False)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_remarks = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "farmer_change_requests"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.number
