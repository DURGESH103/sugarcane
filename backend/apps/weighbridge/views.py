"""Weighbridge APIs: devices (staff), the local agent (device key), weighments, corrections and reports."""

from datetime import timedelta

import django_filters
from django.conf import settings
from django.db.models import Count, F, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsStaffUser
from apps.core.filters import LocalDateFilter
from apps.procurement.models import CaneDelivery, DeliveryStatus
from apps.procurement.models import WeighmentStatus as DeliveryWeighment

from . import serializers as s
from .authentication import DeviceKeyAuthentication, IsDeviceAgent
from .models import CorrectionStatus, WeighbridgeDevice, Weighment, WeighmentStatus, WeightCorrection, WeightSource
from .services import agent as agent_service
from .services import devices as device_service
from .services import reports
from .services import weighments as weighment_service

TAG_DEVICES = ["Weighbridge devices"]
TAG_AGENT = ["Weighbridge agent"]
TAG = ["Weighments"]


def _download(content: bytes, filename: str, content_type: str) -> HttpResponse:
    response = HttpResponse(content, content_type=content_type)
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Cache-Control"] = "private, no-store"
    return response


def _filters(request) -> dict:
    return {k: v for k, v in request.query_params.items() if k not in ("file_format", "page", "page_size")}


# --------------------------------------------------------------------------- devices
_DEVICE_PERMS = {
    "create": Perm.WEIGHBRIDGE_DEVICES,
    "partial_update": Perm.WEIGHBRIDGE_DEVICES,
    "update": Perm.WEIGHBRIDGE_DEVICES,
    "issue_key": Perm.WEIGHBRIDGE_DEVICES,
}


@extend_schema_view(
    list=extend_schema(tags=TAG_DEVICES, summary="List weighbridges"),
    retrieve=extend_schema(tags=TAG_DEVICES, summary="Get a weighbridge"),
    create=extend_schema(
        tags=TAG_DEVICES,
        summary="Add a weighbridge",
        request=s.DeviceWriteSerializer,
        responses={201: s.DeviceSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_DEVICES, summary="Change a weighbridge", request=s.DeviceWriteSerializer, responses=s.DeviceSerializer
    ),
)
class DeviceViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Devices are deactivated, never deleted: their readings back recorded weighments."""

    serializer_class = s.DeviceSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        code = _DEVICE_PERMS.get(self.action, Perm.WEIGHBRIDGE_VIEW)
        if self.action == "calibrations" and self.request.method == "POST":
            code = Perm.WEIGHBRIDGE_DEVICES
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_queryset(self):
        qs = WeighbridgeDevice.objects.prefetch_related("calibrations")
        if self.action == "list" and self.request.query_params.get("active") == "true":
            qs = qs.filter(is_active=True)
        return qs

    def _out(self, device, code=status.HTTP_200_OK):
        return Response(s.DeviceSerializer(WeighbridgeDevice.objects.get(pk=device.pk)).data, status=code)

    def create(self, request, *args, **kwargs):
        data = s.DeviceWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(device_service.save_device(request.user, dict(data.validated_data)), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        device = self.get_object()
        data = s.DeviceWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return self._out(device_service.save_device(request.user, dict(data.validated_data), device))

    @extend_schema(
        tags=TAG_DEVICES,
        summary="Issue a new agent key (shown once; the previous key stops working)",
        request=None,
        responses=inline_serializer("DeviceKey", {"key": serializers.CharField(), "prefix": serializers.CharField()}),
    )
    @action(detail=True, methods=["post"], url_path="issue-key")
    def issue_key(self, request, pk=None):
        key = device_service.issue_key(request.user, self.get_object())
        response = Response({"key": key, "prefix": key[:10]})
        response["Cache-Control"] = "no-store"
        return response

    @extend_schema(tags=TAG_DEVICES, summary="Live reading and connection state", responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["get"])
    def live(self, request, pk=None):
        return Response(agent_service.live_reading(self.get_object()))

    @extend_schema(
        tags=TAG_DEVICES,
        summary="Calibration records",
        request=s.CalibrationSerializer,
        responses=s.CalibrationSerializer(many=True),
        methods=["GET", "POST"],
    )
    @action(detail=True, methods=["get", "post"])
    def calibrations(self, request, pk=None):
        device = self.get_object()
        if request.method == "POST":
            data = s.CalibrationSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            calibration = device_service.record_calibration(request.user, device, dict(data.validated_data))
            return Response(s.CalibrationSerializer(calibration).data, status=status.HTTP_201_CREATED)
        return Response(s.CalibrationSerializer(device.calibrations.select_related("recorded_by"), many=True).data)

    @extend_schema(
        tags=TAG_DEVICES, summary="Device log (newest first, last 200)", responses=s.DeviceLogSerializer(many=True)
    )
    @action(detail=True, methods=["get"])
    def logs(self, request, pk=None):
        return Response(s.DeviceLogSerializer(self.get_object().logs.all()[:200], many=True).data)


# --------------------------------------------------------------------------- local agent
class _AgentView(APIView):
    authentication_classes = [DeviceKeyAuthentication]
    permission_classes = [IsDeviceAgent]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "device_agent"


class AgentConfigView(_AgentView):
    @extend_schema(tags=TAG_AGENT, summary="Settings for this weighbridge", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(agent_service.agent_config(request.auth))


class AgentReadingsView(_AgentView):
    @extend_schema(
        tags=TAG_AGENT,
        summary="Send readings (resending is safe)",
        request=s.AgentReadingBatchSerializer,
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        data = s.AgentReadingBatchSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(agent_service.ingest_readings(request.auth, data.validated_data["readings"]))


class AgentHeartbeatView(_AgentView):
    @extend_schema(
        tags=TAG_AGENT,
        summary="Report the agent's connection state",
        request=s.AgentHeartbeatSerializer,
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        data = s.AgentHeartbeatSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(agent_service.heartbeat(request.auth, **data.validated_data))


class AgentEventsView(_AgentView):
    @extend_schema(
        tags=TAG_AGENT,
        summary="Send device log events",
        request=s.AgentEventBatchSerializer,
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        data = s.AgentEventBatchSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response({"recorded": agent_service.record_agent_events(request.auth, data.validated_data["events"])})


# --------------------------------------------------------------------------- weighments
class WeighmentFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status")
    season = django_filters.NumberFilter(field_name="season_id")
    device = django_filters.NumberFilter(field_name="gross_device_id")
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    delivery = django_filters.NumberFilter(field_name="delivery_id")
    operator = django_filters.NumberFilter(method="filter_operator")
    source = django_filters.ChoiceFilter(choices=WeightSource.choices, method="filter_source")
    corrected = django_filters.BooleanFilter(method="filter_corrected")
    date_from = LocalDateFilter(field_name="gross_at", bound="from")
    date_to = LocalDateFilter(field_name="gross_at", bound="to")

    class Meta:
        model = Weighment
        fields = ["season", "farmer", "delivery"]

    def filter_status(self, queryset, name, value):
        values = [v.strip().upper() for v in value.split(",")]
        values = [v for v in values if v in WeighmentStatus.values]
        return queryset.filter(status__in=values) if values else queryset.none()

    def filter_operator(self, queryset, name, value):
        return queryset.filter(Q(gross_operator_id=value) | Q(tare_operator_id=value) | Q(confirmed_by_id=value))

    def filter_source(self, queryset, name, value):
        if value == WeightSource.MANUAL:
            return queryset.filter(Q(gross_source=value) | Q(tare_source=value))
        return queryset.filter(gross_source=value).exclude(tare_source=WeightSource.MANUAL)

    def filter_corrected(self, queryset, name, value):
        corrected = Q(corrections__status=CorrectionStatus.APPROVED)
        return queryset.filter(corrected).distinct() if value else queryset.exclude(corrected)


def _list_queryset():
    return Weighment.objects.select_related(
        "delivery__variety",
        "farmer__village",
        "season",
        "gross_device",
        "tare_device",
        "gross_operator",
        "tare_operator",
    )


def _detail_queryset():
    return (
        _list_queryset()
        .select_related("gross_reading", "tare_reading", "confirmed_by", "voided_by")
        .prefetch_related(
            "events",
            "corrections__requested_by",
            "corrections__decided_by",
            "corrections__weighment__delivery",
            "corrections__weighment__farmer",
        )
    )


_PERMS = {
    "create": Perm.WEIGHBRIDGE_WEIGH,
    "tare": Perm.WEIGHBRIDGE_WEIGH,
    "confirm": Perm.WEIGHBRIDGE_WEIGH,
    "void": Perm.WEIGHBRIDGE_WEIGH,
    "request_correction": Perm.WEIGHBRIDGE_CORRECT_REQUEST,
    "export": Perm.WEIGHBRIDGE_EXPORT,
    "report_export": Perm.WEIGHBRIDGE_EXPORT,
}
_file_format = OpenApiParameter("file_format", str, enum=["csv", "xlsx"])
_group_by = OpenApiParameter("group_by", str, enum=list(reports.GROUPS))


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Search weighments"),
    retrieve=extend_schema(
        tags=TAG,
        summary="Get a weighment with its readings, history and corrections",
        responses=s.WeighmentDetailSerializer,
    ),
    create=extend_schema(
        tags=TAG,
        summary="Start a weighment: capture the gross (loaded) weight of an arrived delivery",
        request=s.StartWeighmentSerializer,
        responses={201: s.WeighmentDetailSerializer},
    ),
)
class WeighmentViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet
):
    """Weighments are voided or corrected, never deleted or edited in place."""

    filterset_class = WeighmentFilter
    search_fields = [
        "slip_number",
        "delivery__delivery_number",
        "vehicle_number",
        "farmer__full_name",
        "farmer__farmer_code",
    ]
    ordering_fields = ["created_at", "gross_at", "confirmed_at", "net_kg"]
    ordering = ["-created_at", "-id"]

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(_PERMS.get(self.action, Perm.WEIGHBRIDGE_VIEW))()]

    def get_queryset(self):
        return _list_queryset() if self.action in ("list", "export", "report", "report_export") else _detail_queryset()

    def get_serializer_class(self):
        return s.WeighmentListSerializer if self.action == "list" else s.WeighmentDetailSerializer

    def filter_queryset(self, queryset):
        return queryset if self.detail else super().filter_queryset(queryset)

    def _detail(self, weighment, code=status.HTTP_200_OK):
        return Response(s.WeighmentDetailSerializer(_detail_queryset().get(pk=weighment.pk)).data, status=code)

    def create(self, request, *args, **kwargs):
        data = s.StartWeighmentSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        delivery = validated.pop("delivery")
        return self._detail(weighment_service.capture_gross(request.user, delivery, validated), status.HTTP_201_CREATED)

    @extend_schema(
        tags=TAG,
        summary="Capture the tare (empty) weight",
        request=s.CaptureSerializer,
        responses=s.WeighmentDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def tare(self, request, pk=None):
        data = s.CaptureSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(weighment_service.capture_tare(request.user, self.get_object(), dict(data.validated_data)))

    @extend_schema(
        tags=TAG,
        summary="Confirm the weighment; the delivery is accepted with the net weight",
        request=s.WeighmentRemarksSerializer,
        responses=s.WeighmentDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        data = s.WeighmentRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(weighment_service.confirm(request.user, self.get_object(), data.validated_data["remarks"]))

    @extend_schema(
        tags=TAG,
        summary="Void a weighment in progress",
        request=s.WeighmentReasonSerializer,
        responses=s.WeighmentDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        data = s.WeighmentReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(weighment_service.void(request.user, self.get_object(), data.validated_data["reason"]))

    @extend_schema(
        tags=TAG, summary="Print the weighment slip (each print is counted)", request=None, responses=s.SlipSerializer
    )
    @action(detail=True, methods=["post"])
    def slip(self, request, pk=None):
        weighment = weighment_service.print_slip(request.user, self.get_object())
        return Response(
            {
                "factory_name": settings.FACTORY_NAME,
                "copy_number": weighment.slip_print_count,
                "printed_at": timezone.now(),
                "printed_by": request.user.full_name,
                "weighment": s.WeighmentDetailSerializer(_detail_queryset().get(pk=weighment.pk)).data,
            }
        )

    @extend_schema(
        tags=TAG,
        summary="Request a correction (needs approval by someone else)",
        request=s.CorrectionRequestSerializer,
        responses={201: s.CorrectionSerializer},
    )
    @action(detail=True, methods=["post"], url_path="corrections")
    def request_correction(self, request, pk=None):
        data = s.CorrectionRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        correction = weighment_service.request_correction(request.user, self.get_object(), **data.validated_data)
        return Response(s.CorrectionSerializer(correction).data, status=status.HTTP_201_CREATED)

    @extend_schema(tags=TAG, summary="Figures for the weighbridge dashboard", responses=OpenApiTypes.OBJECT)
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def summary(self, request):
        return Response(weighbridge_summary())

    @extend_schema(
        tags=TAG,
        summary="Completed weighments grouped by day, weighbridge, operator or variety",
        parameters=[_group_by],
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def report(self, request):
        queryset = self.filter_queryset(self.get_queryset()).filter(status=WeighmentStatus.COMPLETED)
        return Response(reports.build_report(queryset, request.query_params.get("group_by", "day")))

    @extend_schema(
        tags=TAG,
        summary="Export the grouped report",
        parameters=[_group_by, _file_format],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], url_path="report/export", pagination_class=None)
    def report_export(self, request):
        queryset = self.filter_queryset(self.get_queryset()).filter(status=WeighmentStatus.COMPLETED)
        report = reports.build_report(queryset, request.query_params.get("group_by", "day"))
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        return _download(*reports.export_report(request.user, report, fmt, _filters(request)))

    @extend_schema(
        tags=TAG,
        summary="Export the filtered weighment list",
        parameters=[_file_format],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def export(self, request):
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        return _download(
            *reports.export_weighments(request.user, self.filter_queryset(self.get_queryset()), fmt, _filters(request))
        )


def weighbridge_summary() -> dict:
    today = timezone.localdate()
    completed_today = Weighment.objects.filter(status=WeighmentStatus.COMPLETED, confirmed_on=today)
    totals = completed_today.aggregate(
        count=Count("id"),
        net=Sum("net_kg"),
        manual=Count("id", filter=Q(gross_source=WeightSource.MANUAL) | Q(tare_source=WeightSource.MANUAL)),
    )
    devices = [
        {
            "id": d.pk,
            "code": d.code,
            "name": d.name,
            "connection": device_service.connection_state(d),
            "calibration": device_service.calibration_state(d)["state"],
            "last_seen_at": d.last_seen_at,
        }
        for d in WeighbridgeDevice.objects.filter(is_active=True).prefetch_related("calibrations")
    ]
    since = today - timedelta(days=13)
    daily = {
        row["day"]: row
        for row in Weighment.objects.filter(status=WeighmentStatus.COMPLETED, confirmed_on__gte=since)
        .values(day=F("confirmed_on"))
        .annotate(count=Count("id"), net=Sum("net_kg"))
    }
    return {
        "today": {
            "date": today.isoformat(),
            "completed": totals["count"],
            "net_kg": totals["net"] or 0,
            "manual": totals["manual"],
        },
        "waiting_gross": CaneDelivery.objects.filter(
            status=DeliveryStatus.ARRIVED, weighment_status=DeliveryWeighment.PENDING
        ).count(),
        "waiting_tare": Weighment.objects.filter(status=WeighmentStatus.IN_PROGRESS, tare_kg__isnull=True).count(),
        "waiting_confirmation": Weighment.objects.filter(
            status=WeighmentStatus.IN_PROGRESS, tare_kg__isnull=False
        ).count(),
        "pending_corrections": WeightCorrection.objects.filter(status=CorrectionStatus.PENDING).count(),
        "devices": devices,
        "daily": [
            {
                "date": (since + timedelta(days=i)).isoformat(),
                "weighments": daily.get(since + timedelta(days=i), {}).get("count", 0),
                "net_kg": daily.get(since + timedelta(days=i), {}).get("net") or 0,
            }
            for i in range(14)
        ],
    }


# --------------------------------------------------------------------------- corrections
@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="Weight corrections",
        parameters=[OpenApiParameter("status", str, enum=CorrectionStatus.values)],
    ),
)
class CorrectionViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = s.CorrectionSerializer
    ordering = ["-requested_at"]

    def get_permissions(self):
        code = Perm.WEIGHBRIDGE_CORRECT_APPROVE if self.action in ("approve", "reject") else Perm.WEIGHBRIDGE_VIEW
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_queryset(self):
        qs = WeightCorrection.objects.select_related(
            "weighment__delivery", "weighment__farmer", "requested_by", "decided_by"
        )
        value = self.request.query_params.get("status")
        if self.action == "list" and value in CorrectionStatus.values:
            qs = qs.filter(status=value)
        return qs

    @extend_schema(
        tags=TAG, summary="Approve a correction", request=s.WeighmentRemarksSerializer, responses=s.CorrectionSerializer
    )
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        data = s.WeighmentRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        correction = weighment_service.approve_correction(
            request.user, self.get_object(), data.validated_data["remarks"]
        )
        return Response(s.CorrectionSerializer(self.get_queryset().get(pk=correction.pk)).data)

    @extend_schema(
        tags=TAG, summary="Reject a correction", request=s.WeighmentRemarksSerializer, responses=s.CorrectionSerializer
    )
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        data = s.WeighmentRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        correction = weighment_service.reject_correction(
            request.user, self.get_object(), data.validated_data["remarks"]
        )
        return Response(s.CorrectionSerializer(self.get_queryset().get(pk=correction.pk)).data)
