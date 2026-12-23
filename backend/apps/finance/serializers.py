from decimal import Decimal

from rest_framework import serializers

from apps.farmers.models import Farmer
from apps.land.models import CaneVariety
from apps.land.serializers import FarmerRefSerializer, VarietyRefSerializer
from apps.procurement.models import CaneDelivery
from apps.seasons.models import Season
from apps.seasons.serializers import SeasonSummarySerializer

from .models import (
    Adjustment,
    AdjustmentDirection,
    Advance,
    CaneRate,
    Deduction,
    DeductionCategory,
    LedgerEntry,
    Payment,
    PaymentAllocation,
    PaymentEvent,
    PaymentMethod,
)

MONEY = {"max_digits": 14, "decimal_places": 2}
POSITIVE = Decimal("0.01")


def _name(user) -> str:
    return user.full_name if user else ""


# --------------------------------------------------------------------------- rates
class CaneRateSerializer(serializers.ModelSerializer):
    season = SeasonSummarySerializer()
    variety = VarietyRefSerializer(allow_null=True)
    status_label = serializers.CharField(source="get_status_display")
    created_by_name = serializers.CharField(source="created_by.full_name", default="")
    submitted_by_name = serializers.CharField(source="submitted_by.full_name", default="")
    decided_by_name = serializers.CharField(source="decided_by.full_name", default="")
    created_by_id = serializers.IntegerField(read_only=True)
    submitted_by_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = CaneRate
        fields = [
            "id",
            "season",
            "variety",
            "rate_per_tonne",
            "effective_from",
            "policy_reference",
            "remarks",
            "status",
            "status_label",
            "created_by_id",
            "created_by_name",
            "created_at",
            "submitted_by_id",
            "submitted_by_name",
            "submitted_at",
            "decided_by_name",
            "decided_at",
            "decision_remarks",
        ]


class CaneRateWriteSerializer(serializers.Serializer):
    season = serializers.PrimaryKeyRelatedField(queryset=Season.objects.all())
    variety = serializers.PrimaryKeyRelatedField(
        queryset=CaneVariety.objects.all(), allow_null=True, required=False, default=None
    )
    rate_per_tonne = serializers.DecimalField(**MONEY, min_value=POSITIVE)
    effective_from = serializers.DateField()
    policy_reference = serializers.CharField(max_length=200)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class FinanceReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)


class FinanceRemarksSerializer(serializers.Serializer):
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


# --------------------------------------------------------------------------- calculation
class FinanceDeliveryRefSerializer(serializers.ModelSerializer):
    variety_code = serializers.CharField(source="variety.code")

    class Meta:
        model = CaneDelivery
        fields = ["id", "delivery_number", "variety_code", "accepted_weight_kg"]


class CalculationRowSerializer(serializers.Serializer):
    delivery = FinanceDeliveryRefSerializer()
    farmer = FarmerRefSerializer(source="delivery.farmer")
    pricing_date = serializers.DateField(allow_null=True)
    quantity_kg = serializers.DecimalField(max_digits=12, decimal_places=3)
    rate_per_tonne = serializers.DecimalField(source="rate.rate_per_tonne", **MONEY, allow_null=True, default=None)
    rate_id = serializers.IntegerField(source="rate.id", allow_null=True, default=None)
    amount = serializers.DecimalField(**MONEY, allow_null=True)
    posted = serializers.DecimalField(**MONEY)
    difference = serializers.DecimalField(**MONEY, allow_null=True)
    state = serializers.CharField()


class PostCreditsSerializer(serializers.Serializer):
    season = serializers.PrimaryKeyRelatedField(
        queryset=Season.objects.all(), required=False, allow_null=True, default=None
    )
    farmer = serializers.PrimaryKeyRelatedField(
        queryset=Farmer.objects.all(), required=False, allow_null=True, default=None
    )
    deliveries = serializers.ListField(child=serializers.IntegerField(), required=False, default=list, max_length=2000)


# --------------------------------------------------------------------------- advances, deductions, adjustments
class DeductionCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = DeductionCategory
        fields = ["id", "code", "name", "description", "is_active"]


class DeductionCategoryWriteSerializer(serializers.Serializer):
    code = serializers.RegexField(
        r"^[A-Za-z][A-Za-z0-9_]{1,29}$", error_messages={"invalid": "Use 2 to 30 letters, digits or underscores."}
    )
    name = serializers.CharField(max_length=120)
    description = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    is_active = serializers.BooleanField(required=False, default=True)


ENTRY_FIELDS = [
    "id",
    "number",
    "farmer",
    "season",
    "amount",
    "reference",
    "reason",
    "status",
    "status_label",
    "created_by_id",
    "created_by_name",
    "created_at",
    "decided_by_name",
    "decided_at",
    "decision_remarks",
    "reversed_by_name",
    "reversed_at",
    "reversal_reason",
]


class _EntrySerializer(serializers.ModelSerializer):
    farmer = FarmerRefSerializer()
    season = SeasonSummarySerializer(allow_null=True)
    status_label = serializers.CharField(source="get_status_display")
    created_by_id = serializers.IntegerField(read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default="")
    decided_by_name = serializers.CharField(source="decided_by.full_name", default="")
    reversed_by_name = serializers.CharField(source="reversed_by.full_name", default="")


class AdvanceSerializer(_EntrySerializer):
    recovery = serializers.SerializerMethodField()

    class Meta:
        model = Advance
        fields = [*ENTRY_FIELDS, "advance_date", "recovery"]

    def get_recovery(self, advance) -> dict | None:
        info = (self.context.get("recovery") or {}).get(advance.pk)
        if info is None:
            return None
        return {"recovered": str(info["recovered"]), "remaining": str(info["remaining"]), "state": info["state"]}


class DeductionSerializer(_EntrySerializer):
    category = DeductionCategorySerializer()
    delivery_number = serializers.CharField(source="delivery.delivery_number", default="")

    class Meta:
        model = Deduction
        fields = [*ENTRY_FIELDS, "category", "delivery", "delivery_number"]


class AdjustmentSerializer(_EntrySerializer):
    direction_label = serializers.CharField(source="get_direction_display")
    delivery_number = serializers.CharField(source="delivery.delivery_number", default="")

    class Meta:
        model = Adjustment
        fields = [*ENTRY_FIELDS, "direction", "direction_label", "delivery", "delivery_number"]


class EntryWriteSerializer(serializers.Serializer):
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all())
    season = serializers.PrimaryKeyRelatedField(
        queryset=Season.objects.all(), required=False, allow_null=True, default=None
    )
    amount = serializers.DecimalField(**MONEY, min_value=POSITIVE)
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    reason = serializers.CharField(max_length=500)
    advance_date = serializers.DateField(required=False, allow_null=True, default=None)
    category = serializers.PrimaryKeyRelatedField(
        queryset=DeductionCategory.objects.all(), required=False, allow_null=True, default=None
    )
    delivery = serializers.PrimaryKeyRelatedField(
        queryset=CaneDelivery.objects.all(), required=False, allow_null=True, default=None
    )
    direction = serializers.ChoiceField(choices=AdjustmentDirection.choices, required=False)


# --------------------------------------------------------------------------- payments
class PaymentListSerializer(serializers.ModelSerializer):
    farmer = FarmerRefSerializer()
    season = SeasonSummarySerializer(allow_null=True)
    status_label = serializers.CharField(source="get_status_display")
    method_label = serializers.CharField(source="get_method_display")
    reconciliation_label = serializers.CharField(source="get_reconciliation_status_display")
    created_by_id = serializers.IntegerField(read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default="")
    approved_by_name = serializers.CharField(source="approved_by.full_name", default="")

    class Meta:
        model = Payment
        fields = [
            "id",
            "number",
            "farmer",
            "season",
            "amount",
            "method",
            "method_label",
            "status",
            "status_label",
            "bank_reference",
            "paid_on",
            "reconciliation_status",
            "reconciliation_label",
            "account_last4",
            "ifsc",
            "bank_name",
            "bank_file_exported_at",
            "bank_file_export_count",
            "created_by_id",
            "created_by_name",
            "created_at",
            "approved_by_name",
            "approved_at",
        ]


class PaymentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = PaymentEvent
        fields = ["id", "event", "label", "actor_label", "remarks", "details", "created_at"]


class AllocationSerializer(serializers.ModelSerializer):
    delivery_number = serializers.CharField(source="delivery.delivery_number", default="")

    class Meta:
        model = PaymentAllocation
        fields = ["id", "delivery", "delivery_number", "amount", "is_active", "released_at"]


class PaymentDetailSerializer(PaymentListSerializer):
    events = PaymentEventSerializer(many=True)
    allocations = AllocationSerializer(many=True)
    recorded_by_name = serializers.CharField(source="recorded_by.full_name", default="")
    recorded_by_id = serializers.IntegerField(read_only=True)
    reconciled_by_name = serializers.CharField(source="reconciled_by.full_name", default="")

    class Meta(PaymentListSerializer.Meta):
        fields = [
            *PaymentListSerializer.Meta.fields,
            "account_holder_name",
            "remarks",
            "failure_reason",
            "status_reason",
            "recorded_by_id",
            "recorded_by_name",
            "recorded_at",
            "statement_amount",
            "statement_reference",
            "reconciliation_note",
            "reconciled_by_name",
            "reconciled_at",
            "receipt_print_count",
            "events",
            "allocations",
        ]


class PaymentPrepareSerializer(serializers.Serializer):
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all())
    season = serializers.PrimaryKeyRelatedField(
        queryset=Season.objects.all(), required=False, allow_null=True, default=None
    )
    amount = serializers.DecimalField(**MONEY, min_value=POSITIVE)
    method = serializers.ChoiceField(choices=PaymentMethod.choices, default=PaymentMethod.BANK_TRANSFER)
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    client_request_id = serializers.UUIDField(required=False, allow_null=True, default=None)


class PaymentPaidSerializer(serializers.Serializer):
    bank_reference = serializers.CharField(max_length=40)
    paid_on = serializers.DateField()
    note = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class ReconcileSerializer(serializers.Serializer):
    statement_amount = serializers.DecimalField(**MONEY)
    statement_reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    note = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class BankFileSerializer(serializers.Serializer):
    payments = serializers.ListField(child=serializers.IntegerField(), min_length=1, max_length=1000)


# --------------------------------------------------------------------------- ledger
class LedgerEntrySerializer(serializers.ModelSerializer):
    entry_type_label = serializers.CharField(source="get_entry_type_display")
    season = SeasonSummarySerializer(allow_null=True)
    delivery_number = serializers.CharField(source="delivery.delivery_number", default="")
    payment_number = serializers.CharField(source="payment.number", default="")
    posted_by_name = serializers.CharField(source="posted_by.full_name", default="")
    running_balance = serializers.DecimalField(**MONEY, read_only=True, default=None)

    class Meta:
        model = LedgerEntry
        fields = [
            "id",
            "entry_date",
            "entry_type",
            "entry_type_label",
            "description",
            "amount",
            "running_balance",
            "season",
            "delivery",
            "delivery_number",
            "quantity_kg",
            "rate_per_tonne",
            "payment",
            "payment_number",
            "posted_by_name",
            "posted_at",
        ]


class OwnLedgerEntrySerializer(LedgerEntrySerializer):
    class Meta(LedgerEntrySerializer.Meta):
        fields = [f for f in LedgerEntrySerializer.Meta.fields if f not in ("posted_by_name", "delivery")]


class OutstandingSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source="village.name")
    balance = serializers.DecimalField(**MONEY)
    in_payment = serializers.DecimalField(**MONEY)

    class Meta:
        model = Farmer
        fields = ["id", "farmer_code", "full_name", "mobile", "village_name", "status", "balance", "in_payment"]
