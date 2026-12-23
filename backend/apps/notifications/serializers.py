from rest_framework import serializers

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    is_read = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = ["id", "category", "title", "body", "link", "is_read", "read_at", "created_at"]
        read_only_fields = fields

    def get_is_read(self, obj) -> bool:
        return obj.read_at is not None


class EventSettingSerializer(serializers.Serializer):
    """One event with its channels, as the administrator sees it."""

    event = serializers.CharField(read_only=True)
    label = serializers.CharField(read_only=True)
    description = serializers.CharField(read_only=True)
    category = serializers.CharField(read_only=True)
    sms_enabled = serializers.BooleanField()
    email_enabled = serializers.BooleanField()
    is_default = serializers.BooleanField(read_only=True)
    sms_template_configured = serializers.BooleanField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True, allow_null=True)
    updated_by = serializers.CharField(read_only=True, allow_null=True)


class DeliverySerializer(serializers.ModelSerializer):
    event_label = serializers.CharField(source="get_event_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    user_name = serializers.SerializerMethodField()

    class Meta:
        from .models import NotificationDelivery

        model = NotificationDelivery
        fields = [
            "id",
            "event",
            "event_label",
            "channel",
            "destination",
            "user_name",
            "subject",
            "body",
            "status",
            "status_label",
            "attempts",
            "last_error",
            "provider_reference",
            "created_at",
            "sent_at",
        ]
        read_only_fields = fields

    def get_user_name(self, obj) -> str | None:
        return obj.user.full_name if obj.user_id else None
