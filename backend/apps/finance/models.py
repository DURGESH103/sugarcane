"""Cane rates, the farmer ledger, advances, deductions, adjustments and payments.

Units and rounding
------------------
* Quantity: the accepted net weight in kilograms (Phase 4), converted to tonnes as kg / 1000 (exact).
* Rate: rupees per tonne, two decimal places.
* Amount per delivery: tonnes × rate, rounded once to the paisa (ROUND_HALF_UP). Totals are sums of
  those rounded amounts, so every rupee traces back to a delivery.

The ledger
----------
``LedgerEntry`` is append-only: amounts are signed (+ owed to the farmer, − paid to or recovered from
the farmer) and the balance is their sum:

    outstanding = cane credits + approved adjustments − advances − deductions − payments

Mistakes are corrected with reversing or adjusting entries, never by editing or deleting.
"""

from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from apps.core.models import AuditedModel

MONEY = {"max_digits": 14, "decimal_places": 2}
PAISA = Decimal("0.01")


class FarmerAccount(models.Model):
    """One row per farmer, locked by every money operation so they run one at a time."""

    farmer = models.OneToOneField("farmers.Farmer", on_delete=models.PROTECT, related_name="finance_account")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "finance_accounts"

    def __str__(self) -> str:
        return f"Account of farmer {self.farmer_id}"


# --------------------------------------------------------------------------- rates
class RateStatus(models.TextChoices):
    DRAFT = "DRAFT", "Draft"
    PENDING = "PENDING", "Waiting for approval"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"


class CaneRate(AuditedModel):
    season = models.ForeignKey("seasons.Season", on_delete=models.PROTECT, related_name="cane_rates")
    variety = models.ForeignKey(
        "land.CaneVariety",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="cane_rates",
        help_text="Empty: applies to every variety without a rate of its own.",
    )
    rate_per_tonne = models.DecimalField(**MONEY, validators=[MinValueValidator(PAISA)])
    effective_from = models.DateField()
    policy_reference = models.CharField(max_length=200, help_text="Notification, board resolution or circular.")
    remarks = models.CharField(max_length=500, blank=True)
    status = models.CharField(max_length=10, choices=RateStatus.choices, default=RateStatus.DRAFT)
    #: "<season>:<variety or 0>:<date>" while approved: one approved rate per variety and date.
    approved_key = models.CharField(max_length=40, unique=True, null=True, blank=True, editable=False)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    submitted_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_remarks = models.CharField(max_length=500, blank=True)

    class Meta:
        db_table = "cane_rates"
        ordering = ["-effective_from", "-id"]
        indexes = [models.Index(fields=["season", "status", "effective_from"], name="ix_rate_season_status")]

    def __str__(self) -> str:
        return f"₹{self.rate_per_tonne}/t from {self.effective_from}"


# --------------------------------------------------------------------------- advances, deductions, adjustments
class EntryStatus(models.TextChoices):
    PENDING = "PENDING", "Waiting for approval"
    APPROVED = "APPROVED", "Approved"
    REJECTED = "REJECTED", "Rejected"
    CANCELLED = "CANCELLED", "Cancelled"
    REVERSED = "REVERSED", "Reversed"


class _ApprovedEntry(AuditedModel):
    """Common fields of advances, deductions and adjustments: recorded by one person, approved by another."""

    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="+")
    season = models.ForeignKey("seasons.Season", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    amount = models.DecimalField(**MONEY, validators=[MinValueValidator(PAISA)])
    reference = models.CharField(max_length=100, blank=True)
    reason = models.CharField(max_length=500)
    status = models.CharField(max_length=10, choices=EntryStatus.choices, default=EntryStatus.PENDING)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_remarks = models.CharField(max_length=500, blank=True)
    reversed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversal_reason = models.CharField(max_length=500, blank=True)

    class Meta:
        abstract = True


class Advance(_ApprovedEntry):
    number = models.CharField(max_length=30, unique=True)
    advance_date = models.DateField()

    class Meta:
        db_table = "finance_advances"
        ordering = ["-advance_date", "-id"]

    def __str__(self) -> str:
        return self.number


class DeductionCategory(AuditedModel):
    """Deductions are only allowed in categories the factory has defined; none are seeded."""

    code = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "finance_deduction_categories"
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Deduction(_ApprovedEntry):
    number = models.CharField(max_length=30, unique=True)
    category = models.ForeignKey(DeductionCategory, on_delete=models.PROTECT, related_name="deductions")
    delivery = models.ForeignKey(
        "procurement.CaneDelivery", null=True, blank=True, on_delete=models.PROTECT, related_name="deductions"
    )

    class Meta:
        db_table = "finance_deductions"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.number


class AdjustmentDirection(models.TextChoices):
    CREDIT = "CREDIT", "Credit to the farmer"
    DEBIT = "DEBIT", "Debit from the farmer"


class Adjustment(_ApprovedEntry):
    number = models.CharField(max_length=30, unique=True)
    direction = models.CharField(max_length=6, choices=AdjustmentDirection.choices)
    delivery = models.ForeignKey(
        "procurement.CaneDelivery", null=True, blank=True, on_delete=models.PROTECT, related_name="adjustments"
    )

    class Meta:
        db_table = "finance_adjustments"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.number


# --------------------------------------------------------------------------- payments
class PaymentMethod(models.TextChoices):
    BANK_TRANSFER = "BANK_TRANSFER", "Bank transfer (NEFT/RTGS/IMPS)"
    CHEQUE = "CHEQUE", "Cheque"


class PaymentStatus(models.TextChoices):
    PREPARED = "PREPARED", "Waiting for approval"
    APPROVED = "APPROVED", "Approved, waiting for the bank"
    PAID = "PAID", "Paid"
    FAILED = "FAILED", "Failed"
    CANCELLED = "CANCELLED", "Cancelled"
    REVERSED = "REVERSED", "Reversed"


#: Payments that hold part of the outstanding balance until they are paid, failed or cancelled.
OPEN_PAYMENT_STATUSES = (PaymentStatus.PREPARED, PaymentStatus.APPROVED)


class ReconciliationStatus(models.TextChoices):
    UNRECONCILED = "UNRECONCILED", "Not reconciled"
    MATCHED = "MATCHED", "Matched with the bank"
    MISMATCH = "MISMATCH", "Does not match the bank"


class Payment(AuditedModel):
    number = models.CharField(max_length=30, unique=True, help_text="For example PAY-2026-000001.")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="payments")
    season = models.ForeignKey(
        "seasons.Season", null=True, blank=True, on_delete=models.PROTECT, related_name="payments"
    )
    amount = models.DecimalField(**MONEY, validators=[MinValueValidator(PAISA)])
    method = models.CharField(max_length=14, choices=PaymentMethod.choices, default=PaymentMethod.BANK_TRANSFER)
    # Bank details as they were when the payment was prepared (the full number is never stored here).
    account_holder_name = models.CharField(max_length=150, blank=True)
    account_last4 = models.CharField(max_length=4, blank=True)
    ifsc = models.CharField(max_length=11, blank=True)
    bank_name = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=10, choices=PaymentStatus.choices, default=PaymentStatus.PREPARED)
    remarks = models.CharField(max_length=500, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    #: UTR or cheque number, unique: the same bank transaction cannot pay twice.
    bank_reference = models.CharField(max_length=40, unique=True, null=True, blank=True)
    paid_on = models.DateField(null=True, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    recorded_at = models.DateTimeField(null=True, blank=True)
    failure_reason = models.CharField(max_length=500, blank=True)
    status_reason = models.CharField(max_length=500, blank=True)
    reconciliation_status = models.CharField(
        max_length=12, choices=ReconciliationStatus.choices, default=ReconciliationStatus.UNRECONCILED
    )
    reconciled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    reconciled_at = models.DateTimeField(null=True, blank=True)
    statement_amount = models.DecimalField(**MONEY, null=True, blank=True)
    statement_reference = models.CharField(max_length=60, blank=True)
    reconciliation_note = models.CharField(max_length=500, blank=True)
    #: When the payment was last put in a bank upload file (so a second upload is visible).
    bank_file_exported_at = models.DateTimeField(null=True, blank=True)
    bank_file_export_count = models.PositiveSmallIntegerField(default=0)
    client_request_id = models.UUIDField(unique=True, null=True, blank=True, editable=False)
    receipt_print_count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "finance_payments"
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["status", "created_at"], name="ix_payment_status_time")]

    def __str__(self) -> str:
        return self.number


class PaymentAllocation(models.Model):
    """Which deliveries a paid payment settles (oldest first). Released if the payment is reversed."""

    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="allocations")
    delivery = models.ForeignKey(
        "procurement.CaneDelivery",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="payment_allocations",
        help_text="Empty for the part settling credits that are not tied to a delivery.",
    )
    amount = models.DecimalField(**MONEY, validators=[MinValueValidator(PAISA)])
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "finance_payment_allocations"
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["payment", "delivery"], name="uq_allocation_payment_delivery")]

    def __str__(self) -> str:
        return f"{self.payment_id} → {self.delivery_id}: {self.amount}"


class PaymentEvent(models.Model):
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="events")
    event = models.CharField(max_length=20)
    label = models.CharField(max_length=120)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    actor_label = models.CharField(max_length=200, blank=True)
    remarks = models.CharField(max_length=500, blank=True)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "finance_payment_events"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.payment_id}: {self.event}"


# --------------------------------------------------------------------------- ledger
class EntryType(models.TextChoices):
    CANE_CREDIT = "CANE_CREDIT", "Cane supply"
    CANE_CREDIT_REVISION = "CANE_REVISION", "Cane supply revised"
    ADVANCE = "ADVANCE", "Advance"
    ADVANCE_REVERSAL = "ADVANCE_REVERSAL", "Advance reversed"
    DEDUCTION = "DEDUCTION", "Deduction"
    DEDUCTION_REVERSAL = "DEDUCTION_REVERSAL", "Deduction reversed"
    ADJUSTMENT = "ADJUSTMENT", "Adjustment"
    ADJUSTMENT_REVERSAL = "ADJUSTMENT_REVERSAL", "Adjustment reversed"
    PAYMENT = "PAYMENT", "Payment"
    PAYMENT_REVERSAL = "PAYMENT_REVERSAL", "Payment reversed"


class LedgerEntry(models.Model):
    """One line of a farmer's account. Never edited or deleted."""

    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="ledger_entries")
    season = models.ForeignKey("seasons.Season", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    entry_type = models.CharField(max_length=20, choices=EntryType.choices)
    #: Signed: positive = owed to the farmer, negative = paid to or recovered from the farmer.
    amount = models.DecimalField(**MONEY)
    entry_date = models.DateField()
    description = models.CharField(max_length=300)
    delivery = models.ForeignKey(
        "procurement.CaneDelivery", null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries"
    )
    quantity_kg = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    rate = models.ForeignKey(CaneRate, null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries")
    rate_per_tonne = models.DecimalField(**MONEY, null=True, blank=True)
    advance = models.ForeignKey(Advance, null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries")
    deduction = models.ForeignKey(
        Deduction, null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries"
    )
    adjustment = models.ForeignKey(
        Adjustment, null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries"
    )
    payment = models.ForeignKey(Payment, null=True, blank=True, on_delete=models.PROTECT, related_name="ledger_entries")
    #: Unique per source event (e.g. "advance:12", "pay:7:reversal"): an event cannot be posted twice.
    posting_key = models.CharField(max_length=60, unique=True)
    posted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    posted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "finance_ledger_entries"
        ordering = ["entry_date", "id"]
        indexes = [
            models.Index(fields=["farmer", "entry_date"], name="ix_ledger_farmer_date"),
            models.Index(fields=["entry_type", "entry_date"], name="ix_ledger_type_date"),
        ]

    def __str__(self) -> str:
        return f"{self.posting_key}: {self.amount}"
