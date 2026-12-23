from rest_framework import serializers

from apps.finance.models import Payment
from apps.procurement.models import CaneDelivery

from .models import (
    FAQ,
    Complaint,
    ComplaintAttachment,
    ComplaintCategory,
    ComplaintMessage,
    ComplaintStatus,
    PortalContact,
)


class AttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = ComplaintAttachment
        fields = ["id", "original_name", "content_type", "size", "message", "created_at"]


class MessageSerializer(serializers.ModelSerializer):
    status_change_label = serializers.SerializerMethodField()

    class Meta:
        model = ComplaintMessage
        fields = [
            "id",
            "author_label",
            "from_farmer",
            "internal",
            "body",
            "status_change",
            "status_change_label",
            "created_at",
        ]

    def get_status_change_label(self, obj) -> str:
        return obj.get_status_change_display() if obj.status_change else ""


class ComplaintListSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source="get_category_display")
    status_label = serializers.CharField(source="get_status_display")
    farmer = serializers.SerializerMethodField()
    assigned_to_name = serializers.CharField(source="assigned_to.full_name", default="")
    delivery_number = serializers.CharField(source="delivery.delivery_number", default="")
    payment_number = serializers.CharField(source="payment.number", default="")

    class Meta:
        model = Complaint
        fields = [
            "id",
            "number",
            "farmer",
            "category",
            "category_label",
            "subject",
            "status",
            "status_label",
            "assigned_to_name",
            "delivery",
            "delivery_number",
            "payment",
            "payment_number",
            "unread_by_staff",
            "unread_by_farmer",
            "reopen_count",
            "created_at",
            "last_activity_at",
            "resolved_at",
            "closed_at",
        ]

    def get_farmer(self, obj) -> dict:
        f = obj.farmer
        return {
            "id": f.pk,
            "farmer_code": f.farmer_code,
            "full_name": f.full_name,
            "mobile": f.mobile,
            "village_name": f.village.name,
        }


class ComplaintDetailSerializer(ComplaintListSerializer):
    messages = serializers.SerializerMethodField()
    attachments = serializers.SerializerMethodField()

    class Meta(ComplaintListSerializer.Meta):
        fields = [*ComplaintListSerializer.Meta.fields, "description", "messages", "attachments", "can_reopen"]

    can_reopen = serializers.SerializerMethodField()

    def _public_only(self) -> bool:
        return bool(self.context.get("farmer_view"))

    def get_messages(self, obj) -> list[dict]:
        qs = obj.messages.all()
        if self._public_only():
            qs = qs.filter(internal=False)
        return MessageSerializer(qs, many=True).data

    def get_attachments(self, obj) -> list[dict]:
        qs = obj.attachments.select_related("message")
        if self._public_only():
            qs = qs.exclude(message__internal=True)
        return AttachmentSerializer(qs, many=True).data

    def get_can_reopen(self, obj) -> bool:
        from django.utils import timezone

        from .services import reopen_window

        return (
            obj.status == ComplaintStatus.RESOLVED
            and bool(obj.resolved_at)
            and timezone.now() - obj.resolved_at <= reopen_window()
        )


class OwnComplaintSerializer(ComplaintDetailSerializer):
    class Meta(ComplaintDetailSerializer.Meta):
        fields = [
            f
            for f in ComplaintDetailSerializer.Meta.fields
            if f not in ("farmer", "assigned_to_name", "unread_by_staff")
        ]


class ComplaintCreateSerializer(serializers.Serializer):
    category = serializers.ChoiceField(choices=ComplaintCategory.choices)
    subject = serializers.CharField(max_length=150, min_length=5)
    description = serializers.CharField(max_length=3000, min_length=10)
    delivery = serializers.PrimaryKeyRelatedField(
        queryset=CaneDelivery.objects.all(), required=False, allow_null=True, default=None
    )
    payment = serializers.PrimaryKeyRelatedField(
        queryset=Payment.objects.all(), required=False, allow_null=True, default=None
    )


class ReplySerializer(serializers.Serializer):
    body = serializers.CharField(max_length=3000, required=False, allow_blank=True, default="")


class StaffUpdateSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=3000, required=False, allow_blank=True, default="")
    internal = serializers.BooleanField(required=False, default=False)
    status = serializers.ChoiceField(choices=ComplaintStatus.choices, required=False, allow_null=True, default=None)
    assign_to = serializers.IntegerField(required=False, allow_null=True, default=None)


class ReopenSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000)


class ContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = PortalContact
        fields = ["phone", "alternate_phone", "email", "address", "office_hours", "notes", "updated_at"]
        read_only_fields = ["updated_at"]


class FAQSerializer(serializers.ModelSerializer):
    class Meta:
        model = FAQ
        fields = ["id", "question", "answer", "order", "is_active"]
