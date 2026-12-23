"""Administrator screens: which channels each event uses, and the SMS/email log."""

import django_filters
from django.conf import settings
from django.utils.module_loading import import_string
from drf_spectacular.utils import extend_schema, extend_schema_view, inline_serializer
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission
from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from . import delivery as delivery_service
from .events import EVENTS, enqueue
from .models import DeliveryStatus, NotificationDelivery, NotificationEvent, NotificationSetting
from .serializers import DeliverySerializer, EventSettingSerializer

SettingsPermission = HasPermission.require(Perm.SETTINGS_MANAGE)


def _event_rows() -> list[dict]:
    saved = {row.event: row for row in NotificationSetting.objects.select_related("updated_by")}
    templates = getattr(settings, "MSG91_TEMPLATES", {}) or {}
    rows = []
    for event, label in NotificationEvent.choices:
        spec, row = EVENTS[event], saved.get(event)
        rows.append(
            {
                "event": event,
                "label": label,
                "description": spec.description,
                "category": spec.category,
                "sms_enabled": row.sms_enabled if row else spec.sms,
                "email_enabled": row.email_enabled if row else spec.email,
                "is_default": row is None,
                "sms_template_configured": bool(templates.get(event)),
                "updated_at": row.updated_at if row else None,
                "updated_by": row.updated_by.full_name if row and row.updated_by_id else None,
            }
        )
    return rows


def _backend_label(path: str) -> str:
    try:
        return import_string(path).__name__
    except ImportError:
        return path.rsplit(".", 1)[-1]


class ChannelStatusView(APIView):
    """What is set up on the server (never the keys themselves)."""

    permission_classes = [SettingsPermission]

    @extend_schema(
        tags=["Notification settings"],
        summary="SMS and email providers in use",
        responses=inline_serializer(
            "ChannelStatus",
            {
                "sms_backend": serializers.CharField(),
                "sms_live": serializers.BooleanField(),
                "sms_ready": serializers.BooleanField(),
                "email_backend": serializers.CharField(),
                "email_live": serializers.BooleanField(),
                "queued": serializers.IntegerField(),
                "failed": serializers.IntegerField(),
            },
        ),
    )
    def get(self, request):
        sms_backend = _backend_label(settings.SMS_BACKEND)
        sms_live = sms_backend == "MSG91SMSBackend"
        email_backend = (
            settings.EMAIL_BACKEND.rsplit(".", 2)[-2] if "." in settings.EMAIL_BACKEND else settings.EMAIL_BACKEND
        )
        counts = {
            s: NotificationDelivery.objects.filter(status=s).count()
            for s in (DeliveryStatus.QUEUED, DeliveryStatus.FAILED)
        }
        return Response(
            {
                "sms_backend": sms_backend,
                "sms_live": sms_live,
                "sms_ready": (not sms_live) or bool(getattr(settings, "MSG91_AUTH_KEY", "")),
                "email_backend": email_backend,
                "email_live": settings.EMAIL_BACKEND.endswith("smtp.EmailBackend"),
                "queued": counts[DeliveryStatus.QUEUED],
                "failed": counts[DeliveryStatus.FAILED],
            }
        )


class EventSettingsView(APIView):
    permission_classes = [SettingsPermission]

    @extend_schema(
        tags=["Notification settings"], summary="Channels per event", responses=EventSettingSerializer(many=True)
    )
    def get(self, request):
        return Response(EventSettingSerializer(_event_rows(), many=True).data)

    @extend_schema(
        tags=["Notification settings"],
        summary="Change the channels of one event",
        request=inline_serializer(
            "EventSettingUpdate",
            {
                "event": serializers.CharField(),
                "sms_enabled": serializers.BooleanField(),
                "email_enabled": serializers.BooleanField(),
            },
        ),
        responses=EventSettingSerializer,
    )
    def put(self, request):
        event = request.data.get("event")
        if event not in NotificationEvent.values:
            raise ServiceError(
                "Choose a notification event.", code="validation_error", fields={"event": ["Unknown event."]}
            )
        data = EventSettingSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        before = next(r for r in _event_rows() if r["event"] == event)
        sms = data.validated_data.get("sms_enabled", before["sms_enabled"])
        email = data.validated_data.get("email_enabled", before["email_enabled"])
        NotificationSetting.objects.update_or_create(
            event=event, defaults={"sms_enabled": sms, "email_enabled": email, "updated_by": request.user}
        )
        audit.record(
            AuditAction.NOTIFICATION_SETTINGS_SAVED,
            actor=request.user,
            entity_type="notifications.NotificationSetting",
            entity_id=event,
            entity_label=NotificationEvent(event).label,
            changes={
                "sms": {"from": before["sms_enabled"], "to": sms},
                "email": {"from": before["email_enabled"], "to": email},
            },
        )
        return Response(EventSettingSerializer(next(r for r in _event_rows() if r["event"] == event)).data)


class DeliveryFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    date_to = django_filters.DateFilter(field_name="created_at", lookup_expr="date__lte")

    class Meta:
        model = NotificationDelivery
        fields = ["status", "channel", "event", "date_from", "date_to"]


@extend_schema_view(
    list=extend_schema(tags=["Notification settings"], summary="SMS and email log"),
    retrieve=extend_schema(tags=["Notification settings"], summary="One SMS or email"),
)
class DeliveryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [SettingsPermission]
    serializer_class = DeliverySerializer
    filterset_class = DeliveryFilter
    search_fields = ["destination", "body", "subject"]
    ordering_fields = ["created_at", "sent_at"]

    def get_queryset(self):
        return NotificationDelivery.objects.select_related("user")

    @extend_schema(tags=["Notification settings"], summary="Send a failed message again", request=None)
    @action(detail=True, methods=["post"])
    def retry(self, request, pk=None):
        item = self.get_object()
        if item.status != DeliveryStatus.FAILED:
            raise ServiceError("Only a failed message can be sent again.", code="invalid_status", status_code=409)
        item = delivery_service.retry_failed(item)
        audit.record(
            AuditAction.NOTIFICATION_RETRIED,
            actor=request.user,
            entity=item,
            changes={"channel": item.channel, "event": item.event},
        )
        enqueue(item.pk)
        item.refresh_from_db()
        return Response(self.get_serializer(item).data)
