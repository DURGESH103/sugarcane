from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.accounts.validators import MOBILE_RE, normalize_mobile
from apps.locations.models import Village
from apps.locations.serializers import LocationSummarySerializer

from . import validators as v
from .models import (
    DocumentStatus,
    DocumentType,
    Farmer,
    FarmerBankAccount,
    FarmerDocument,
    FarmerStatus,
    FarmerStatusHistory,
    Gender,
    ProfileChangeRequest,
    RelationType,
)


def _run(fn, value, *args):
    try:
        return fn(value, *args)
    except DjangoValidationError as exc:
        raise serializers.ValidationError(exc.messages) from exc


class MobileField(serializers.CharField):
    def to_internal_value(self, data):
        value = normalize_mobile(super().to_internal_value(data))
        if not MOBILE_RE.match(value):
            raise serializers.ValidationError("Enter a valid 10-digit Indian mobile number.")
        return value


# --------------------------------------------------------------------------- input
class FarmerInputSerializer(serializers.Serializer):
    """Personal and address details, shared by self-registration, staff forms and imports."""

    full_name = serializers.CharField(max_length=150)
    relation_type = serializers.ChoiceField(choices=RelationType.choices, default=RelationType.FATHER)
    relative_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(max_length=254, required=False, allow_blank=True, default="")
    date_of_birth = serializers.DateField(required=False, allow_null=True, default=None)
    gender = serializers.ChoiceField(choices=Gender.choices, required=False, allow_blank=True, default="")
    address_line = serializers.CharField(max_length=255)
    village = serializers.PrimaryKeyRelatedField(
        queryset=Village.objects.select_related("taluka__district__state").filter(
            is_active=True, taluka__is_active=True
        )
    )
    pincode = serializers.CharField(max_length=6)

    def validate_full_name(self, value):
        return _run(v.clean_name, value, "Full name")

    def validate_relative_name(self, value):
        return _run(v.clean_name, value, "Father's or husband's name")

    def validate_address_line(self, value):
        value = " ".join(value.split())
        if len(value) < 3:
            raise serializers.ValidationError("Enter the house, street or locality.")
        return value

    def validate_pincode(self, value):
        return _run(v.clean_pincode, value)

    def validate_date_of_birth(self, value):
        return _run(v.clean_date_of_birth, value)

    def validate_email(self, value):
        return (value or "").lower()


class StaffFarmerInputSerializer(FarmerInputSerializer):
    mobile = MobileField(max_length=20)


class StaffFarmerUpdateSerializer(StaffFarmerInputSerializer):
    """All fields optional for PATCH."""

    def __init__(self, *args, **kwargs):
        kwargs.setdefault("partial", True)
        super().__init__(*args, **kwargs)


class BankInputSerializer(serializers.Serializer):
    account_holder_name = serializers.CharField(max_length=150)
    account_number = serializers.CharField(max_length=30)
    ifsc = serializers.CharField(max_length=11)
    bank_name = serializers.CharField(max_length=120)
    branch_name = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")

    def validate_account_holder_name(self, value):
        return _run(v.clean_name, value, "Account holder name")

    def validate_account_number(self, value):
        return _run(v.clean_account_number, value)

    def validate_ifsc(self, value):
        return _run(v.clean_ifsc, value)

    def validate_bank_name(self, value):
        value = " ".join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError("Enter the bank name.")
        return value


BANK_FIELDS = ("account_holder_name", "account_number", "ifsc", "bank_name", "branch_name")


def split_bank(validated: dict) -> tuple[dict, dict]:
    """Separate the bank fields of a combined (flat) payload from the personal fields."""
    data = {k: val for k, val in validated.items() if k not in BANK_FIELDS}
    bank = {k: validated[k] for k in BANK_FIELDS if k in validated}
    return data, bank


class StaffFarmerCreateSerializer(StaffFarmerInputSerializer, BankInputSerializer):
    """Staff form: personal, address and bank fields in one flat payload."""

    approve_now = serializers.BooleanField(default=False)


class RegistrationSubmitSerializer(FarmerInputSerializer, BankInputSerializer):
    """Self-registration (multipart). Documents arrive as files doc_ID_PROOF, doc_BANK_PROOF, doc_PHOTO, doc_OTHER."""


class OwnProfileUpdateSerializer(serializers.Serializer):
    """What a farmer may change directly. Everything else goes through a profile change request."""

    email = serializers.EmailField(max_length=254, required=False, allow_blank=True)

    def validate_email(self, value):
        return (value or "").lower()


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class RemarksSerializer(serializers.Serializer):
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class DuplicateReviewSerializer(serializers.Serializer):
    remark = serializers.CharField(max_length=500)


class DocumentUploadSerializer(serializers.Serializer):
    doc_type = serializers.ChoiceField(choices=DocumentType.choices)
    file = serializers.FileField()


class DocumentReviewSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[DocumentStatus.VERIFIED, DocumentStatus.REJECTED])
    remarks = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class RegistrationOTPRequestSerializer(serializers.Serializer):
    mobile = MobileField(max_length=20)


class RegistrationOTPVerifySerializer(serializers.Serializer):
    mobile = MobileField(max_length=20)
    code = serializers.CharField(max_length=10)


# --------------------------------------------------------------------------- output
class BankAccountSerializer(serializers.ModelSerializer):
    account_number_masked = serializers.CharField(source="masked_number")
    verified_by_name = serializers.CharField(source="verified_by.full_name", default=None)

    class Meta:
        model = FarmerBankAccount
        fields = [
            "account_holder_name",
            "account_number_masked",
            "account_last4",
            "ifsc",
            "bank_name",
            "branch_name",
            "is_verified",
            "verified_by_name",
            "verified_at",
            "updated_at",
        ]


class DocumentSerializer(serializers.ModelSerializer):
    doc_type_label = serializers.CharField(source="get_doc_type_display")
    status_label = serializers.CharField(source="get_status_display")
    reviewed_by_name = serializers.CharField(source="reviewed_by.full_name", default=None)

    class Meta:
        model = FarmerDocument
        fields = [
            "id",
            "doc_type",
            "doc_type_label",
            "original_name",
            "content_type",
            "size",
            "status",
            "status_label",
            "remarks",
            "reviewed_by_name",
            "reviewed_at",
            "created_at",
        ]


class DocumentQueueSerializer(DocumentSerializer):
    farmer = serializers.SerializerMethodField()

    class Meta(DocumentSerializer.Meta):
        fields = [*DocumentSerializer.Meta.fields, "farmer"]

    def get_farmer(self, obj):
        f = obj.farmer
        return {
            "id": f.pk,
            "full_name": f.full_name,
            "farmer_code": f.farmer_code,
            "application_ref": f.application_ref,
            "status": f.status,
            "village_name": f.village.name,
        }


class StatusHistorySerializer(serializers.ModelSerializer):
    from_status_label = serializers.SerializerMethodField()
    to_status_label = serializers.CharField(source="get_to_status_display")

    class Meta:
        model = FarmerStatusHistory
        fields = [
            "id",
            "from_status",
            "from_status_label",
            "to_status",
            "to_status_label",
            "actor_label",
            "remarks",
            "created_at",
        ]

    def get_from_status_label(self, obj):
        return FarmerStatus(obj.from_status).label if obj.from_status else ""


class FarmerListSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display")
    source_label = serializers.CharField(source="get_source_display")
    village_name = serializers.CharField(source="village.name")
    taluka_name = serializers.CharField(source="village.taluka.name")
    district_name = serializers.CharField(source="village.taluka.district.name")
    pending_documents = serializers.IntegerField(read_only=True, default=0)
    bank_verified = serializers.BooleanField(source="bank_account.is_verified", default=False)
    has_possible_duplicates = serializers.BooleanField(source="has_unreviewed_duplicates")

    class Meta:
        model = Farmer
        fields = [
            "id",
            "farmer_code",
            "application_ref",
            "full_name",
            "relation_type",
            "relative_name",
            "mobile",
            "village",
            "village_name",
            "taluka_name",
            "district_name",
            "status",
            "status_label",
            "source",
            "source_label",
            "registered_at",
            "pending_documents",
            "bank_verified",
            "has_possible_duplicates",
        ]


class FarmerDetailSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display")
    source_label = serializers.CharField(source="get_source_display")
    relation_type_label = serializers.CharField(source="get_relation_type_display")
    gender_label = serializers.CharField(source="get_gender_display")
    location = LocationSummarySerializer(source="village")
    bank_account = serializers.SerializerMethodField()
    documents = DocumentSerializer(many=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    verified_by_name = serializers.CharField(source="verified_by.full_name", default=None)
    decided_by_name = serializers.CharField(source="decided_by.full_name", default=None)
    has_portal_account = serializers.SerializerMethodField()
    has_possible_duplicates = serializers.BooleanField(source="has_unreviewed_duplicates")
    requirements = serializers.SerializerMethodField()

    class Meta:
        model = Farmer
        fields = [
            "id",
            "farmer_code",
            "application_ref",
            "full_name",
            "relation_type",
            "relation_type_label",
            "relative_name",
            "mobile",
            "is_mobile_verified",
            "email",
            "date_of_birth",
            "gender",
            "gender_label",
            "address_line",
            "pincode",
            "location",
            "status",
            "status_label",
            "status_reason",
            "source",
            "source_label",
            "registered_at",
            "created_by_name",
            "verified_by_name",
            "verified_at",
            "decided_by_name",
            "decided_at",
            "bank_account",
            "documents",
            "has_portal_account",
            "has_possible_duplicates",
            "possible_duplicate_ids",
            "duplicates_remark",
            "duplicates_cleared_at",
            "requirements",
            "updated_at",
        ]

    def get_bank_account(self, obj):
        bank = getattr(obj, "bank_account", None)
        return BankAccountSerializer(bank).data if bank else None

    def get_has_portal_account(self, obj):
        return bool(obj.user_id)

    def get_requirements(self, obj):
        from .services.lifecycle import outstanding_requirements

        if obj.status not in (FarmerStatus.PENDING, FarmerStatus.VERIFIED):
            return []
        return outstanding_requirements(obj)


class DuplicateMatchSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display")
    village_name = serializers.CharField(source="village.name")
    taluka_name = serializers.CharField(source="village.taluka.name")

    class Meta:
        model = Farmer
        fields = [
            "id",
            "farmer_code",
            "application_ref",
            "full_name",
            "relative_name",
            "mobile",
            "date_of_birth",
            "village_name",
            "taluka_name",
            "status",
            "status_label",
        ]


class OwnBankAccountSerializer(BankAccountSerializer):
    class Meta(BankAccountSerializer.Meta):
        fields = ["account_holder_name", "account_number_masked", "ifsc", "bank_name", "branch_name", "is_verified"]


class OwnDocumentSerializer(DocumentSerializer):
    class Meta(DocumentSerializer.Meta):
        fields = [
            "id",
            "doc_type",
            "doc_type_label",
            "original_name",
            "content_type",
            "size",
            "status",
            "status_label",
            "remarks",
            "created_at",
        ]


class OwnFarmerProfileSerializer(FarmerDetailSerializer):
    """The farmer's own view: no internal review details."""

    documents = OwnDocumentSerializer(many=True)

    def get_bank_account(self, obj):
        bank = getattr(obj, "bank_account", None)
        return OwnBankAccountSerializer(bank).data if bank else None

    class Meta(FarmerDetailSerializer.Meta):
        fields = [
            "farmer_code",
            "application_ref",
            "full_name",
            "relation_type",
            "relation_type_label",
            "relative_name",
            "mobile",
            "email",
            "date_of_birth",
            "gender",
            "gender_label",
            "address_line",
            "pincode",
            "location",
            "status",
            "status_label",
            "registered_at",
            "decided_at",
            "bank_account",
            "documents",
        ]


# --------------------------------------------------------------------------- self-registration responses
class CodeSentSerializer(serializers.Serializer):
    detail = serializers.CharField()
    expires_in = serializers.IntegerField()
    resend_after = serializers.IntegerField()


class ApplicationDocumentSerializer(serializers.Serializer):
    doc_type = serializers.ChoiceField(choices=DocumentType.choices)
    label = serializers.CharField()
    status = serializers.ChoiceField(choices=DocumentStatus.choices)
    remarks = serializers.CharField()


class ApplicationSummarySerializer(serializers.Serializer):
    application_ref = serializers.CharField()
    farmer_code = serializers.CharField(allow_null=True)
    status = serializers.ChoiceField(choices=FarmerStatus.choices)
    status_label = serializers.CharField()
    registered_at = serializers.DateTimeField()
    reason = serializers.CharField()
    documents = ApplicationDocumentSerializer(many=True)


class RegistrationVerifiedSerializer(serializers.Serializer):
    registration_token = serializers.CharField()
    expires_in = serializers.IntegerField()
    application = ApplicationSummarySerializer(allow_null=True)


# --------------------------------------------------------------------------- profile change requests
class ChangeRequestInputSerializer(serializers.Serializer):
    """Only the fields the farmer wants to change are sent; bank details all together or not at all."""

    full_name = serializers.CharField(max_length=150, required=False)
    relation_type = serializers.ChoiceField(choices=RelationType.choices, required=False)
    relative_name = serializers.CharField(max_length=150, required=False)
    mobile = MobileField(required=False)
    date_of_birth = serializers.DateField(required=False, allow_null=True)
    gender = serializers.ChoiceField(choices=Gender.choices, required=False, allow_blank=True)
    village = serializers.PrimaryKeyRelatedField(
        queryset=Village.objects.filter(is_active=True, taluka__is_active=True), required=False
    )
    address_line = serializers.CharField(max_length=255, required=False)
    pincode = serializers.CharField(max_length=6, required=False)
    account_holder_name = serializers.CharField(max_length=150, required=False)
    account_number = serializers.CharField(max_length=18, required=False)
    ifsc = serializers.CharField(max_length=11, required=False)
    bank_name = serializers.CharField(max_length=120, required=False)
    branch_name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    reason = serializers.CharField(max_length=500)

    BANK = ("account_holder_name", "account_number", "ifsc", "bank_name")

    def validate_full_name(self, value):
        return _run(v.clean_name, value, "Full name")

    def validate_relative_name(self, value):
        return _run(v.clean_name, value, "Father's or husband's name")

    def validate_pincode(self, value):
        return _run(v.clean_pincode, value)

    def validate_address_line(self, value):
        return " ".join(value.split())

    def validate_account_number(self, value):
        return _run(v.clean_account_number, value)

    def validate_ifsc(self, value):
        return _run(v.clean_ifsc, value)

    def validate(self, attrs):
        given = [k for k in self.BANK if attrs.get(k)]
        if given and len(given) != len(self.BANK):
            missing = [k for k in self.BANK if not attrs.get(k)]
            raise serializers.ValidationError({k: ["Needed when changing bank details."] for k in missing})
        return attrs


class ChangeRequestSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display")
    farmer = serializers.SerializerMethodField()
    decided_by_name = serializers.CharField(source="decided_by.full_name", default="")
    document_id = serializers.IntegerField(source="document.id", default=None)
    document_status = serializers.CharField(source="document.status", default="")
    village_names = serializers.SerializerMethodField()

    class Meta:
        model = ProfileChangeRequest
        fields = [
            "id",
            "number",
            "farmer",
            "changes",
            "current",
            "bank_details",
            "reason",
            "document_id",
            "document_status",
            "status",
            "status_label",
            "created_at",
            "decided_by_name",
            "decided_at",
            "decision_remarks",
            "village_names",
        ]

    def get_farmer(self, obj) -> dict:
        f = obj.farmer
        return {
            "id": f.pk,
            "farmer_code": f.farmer_code,
            "full_name": f.full_name,
            "mobile": f.mobile,
            "status": f.status,
        }

    def get_village_names(self, obj) -> dict:
        """Villages are stored by id; give their names so the old and new values can be read."""
        ids = {v for v in ((obj.changes or {}).get("village"), (obj.current or {}).get("village")) if v}
        names = dict(Village.objects.filter(pk__in=ids).values_list("pk", "name")) if ids else {}
        return {str(k): v for k, v in names.items()}


class OwnChangeRequestSerializer(ChangeRequestSerializer):
    class Meta(ChangeRequestSerializer.Meta):
        fields = [f for f in ChangeRequestSerializer.Meta.fields if f not in ("decided_by_name", "farmer")]
