"""Transporter, vehicle and cane delivery APIs."""

from datetime import timedelta

import django_filters
from django.conf import settings
from django.db.models import Count, OuterRef, Q, Subquery, Sum
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsFarmer, IsStaffUser
from apps.core.exceptions import ServiceError
from apps.core.pagination import StandardPagination
from apps.seasons.models import Season, SeasonStatus

from . import serializers as s
from .models import (
    OPEN_DELIVERY_STATUSES,
    CaneDelivery,
    DeliveryStatus,
    Transporter,
    Vehicle,
    VehicleType,
    WeighmentStatus,
)
from .services import deliveries as delivery_service
from .services import fleet, reports

TAG_FLEET = ["Vehicles and transporters"]
TAG = ["Cane deliveries"]
TAG_PORTAL = ["Farmer portal"]


def _any_permission(*codes):
    class _HasAny(BasePermission):
        message = "You do not have permission to perform this action."

        def has_permission(self, request, view):
            user = request.user
            return bool(user and user.is_authenticated and any(user.has_app_permission(c) for c in codes))

    return _HasAny


def _download(content: bytes, filename: str, content_type: str) -> HttpResponse:
    response = HttpResponse(content, content_type=content_type)
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Cache-Control"] = "private, no-store"
    return response


class _ActiveStateFilter(django_filters.FilterSet):
    state = django_filters.ChoiceFilter(
        method="filter_state",
        choices=[("active", "Active"), ("inactive", "Inactive"), ("all", "All")],
        help_text="active (default), inactive or all",
    )

    def filter_state(self, queryset, name, value):
        if value == "inactive":
            return queryset.filter(is_active=False)
        if value == "all":
            return queryset
        return queryset.filter(is_active=True)

    def filter_queryset(self, queryset):
        if not self.data.get("state"):
            queryset = queryset.filter(is_active=True)
        return super().filter_queryset(queryset)


class _FleetViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                    mixins.UpdateModelMixin, viewsets.GenericViewSet):  # fmt: skip
    http_method_names = ["get", "post", "patch", "head", "options"]
    write_serializer_class = None
    save_fn = None

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser(), _any_permission(Perm.DELIVERIES_VIEW, Perm.VEHICLES_MANAGE)()]
        return [IsStaffUser(), HasPermission.require(Perm.VEHICLES_MANAGE)()]

    def filter_queryset(self, queryset):
        # List filters (such as "active only" by default) never hide a record opened by id.
        return queryset if self.detail else super().filter_queryset(queryset)

    def _out(self, obj, status_code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_queryset().get(pk=obj.pk)).data, status=status_code)

    def create(self, request, *args, **kwargs):
        data = self.write_serializer_class(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(type(self).save_fn(request.user, dict(data.validated_data)), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        data = self.write_serializer_class(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return self._out(type(self).save_fn(request.user, dict(data.validated_data), instance))


class TransporterFilter(_ActiveStateFilter):
    class Meta:
        model = Transporter
        fields = []


@extend_schema_view(
    list=extend_schema(tags=TAG_FLEET, summary="Search transporters"),
    retrieve=extend_schema(tags=TAG_FLEET, summary="Get a transporter"),
    create=extend_schema(
        tags=TAG_FLEET,
        summary="Add a transporter",
        request=s.TransporterWriteSerializer,
        responses={201: s.TransporterSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_FLEET,
        summary="Edit or deactivate a transporter",
        request=s.TransporterWriteSerializer,
        responses=s.TransporterSerializer,
    ),
)
class TransporterViewSet(_FleetViewSet):
    serializer_class = s.TransporterSerializer
    write_serializer_class = s.TransporterWriteSerializer
    save_fn = staticmethod(fleet.save_transporter)
    filterset_class = TransporterFilter
    search_fields = ["name", "mobile"]
    ordering_fields = ["name", "created_at"]
    ordering = ["name"]

    def get_queryset(self):
        return Transporter.objects.annotate(vehicle_count=Count("vehicles", filter=Q(vehicles__is_active=True)))


class VehicleFilter(_ActiveStateFilter):
    vehicle_type = django_filters.ChoiceFilter(choices=VehicleType.choices)
    transporter = django_filters.NumberFilter(field_name="transporter_id")
    busy = django_filters.BooleanFilter(method="filter_busy", help_text="Carrying an open delivery")

    class Meta:
        model = Vehicle
        fields = ["vehicle_type", "transporter"]

    def filter_busy(self, queryset, name, value):
        return queryset.filter(open_delivery_number__isnull=not value)


@extend_schema_view(
    list=extend_schema(tags=TAG_FLEET, summary="Search vehicles"),
    retrieve=extend_schema(tags=TAG_FLEET, summary="Get a vehicle"),
    create=extend_schema(
        tags=TAG_FLEET,
        summary="Register a vehicle",
        request=s.VehicleWriteSerializer,
        responses={201: s.VehicleSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_FLEET,
        summary="Edit or deactivate a vehicle",
        request=s.VehicleWriteSerializer,
        responses=s.VehicleSerializer,
    ),
)
class VehicleViewSet(_FleetViewSet):
    serializer_class = s.VehicleSerializer
    write_serializer_class = s.VehicleWriteSerializer
    save_fn = staticmethod(fleet.save_vehicle)
    filterset_class = VehicleFilter
    search_fields = ["registration_number", "owner_name", "transporter__name"]
    ordering_fields = ["registration_number", "created_at"]
    ordering = ["registration_number"]

    def get_queryset(self):
        open_delivery = CaneDelivery.objects.filter(vehicle=OuterRef("pk"), status__in=OPEN_DELIVERY_STATUSES).values(
            "delivery_number"
        )[:1]
        return Vehicle.objects.select_related("transporter").annotate(open_delivery_number=Subquery(open_delivery))


# --------------------------------------------------------------------------- deliveries
class DeliveryFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status", help_text="One status or a comma-separated list")
    weighment_status = django_filters.ChoiceFilter(choices=WeighmentStatus.choices)
    season = django_filters.NumberFilter(field_name="season_id")
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    crop = django_filters.NumberFilter(field_name="crop_id")
    variety = django_filters.NumberFilter(field_name="variety_id")
    vehicle = django_filters.NumberFilter(field_name="vehicle_id")
    transporter = django_filters.NumberFilter(field_name="transporter_id")
    village = django_filters.NumberFilter(field_name="farmer__village_id")
    taluka = django_filters.NumberFilter(field_name="farmer__village__taluka_id")
    district = django_filters.NumberFilter(field_name="farmer__village__taluka__district_id")
    date_from = django_filters.DateFilter(field_name="delivery_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="delivery_date", lookup_expr="lte")

    class Meta:
        model = CaneDelivery
        fields = ["season", "farmer", "crop", "variety", "vehicle", "transporter", "weighment_status"]

    def filter_status(self, queryset, name, value):
        values = [part.strip().upper() for part in value.split(",") if part.strip()]
        values = [v for v in values if v in DeliveryStatus.values]
        return queryset.filter(status__in=values) if values else queryset.none()


def _list_queryset():
    return CaneDelivery.objects.select_related(
        "season", "farmer__village", "variety", "vehicle", "transporter", "crop__land__village"
    )


def _detail_queryset():
    return _list_queryset().select_related("created_by", "arrival_recorded_by").prefetch_related("events")


_PERMISSIONS = {
    "create": Perm.DELIVERIES_CREATE,
    "partial_update": Perm.DELIVERIES_UPDATE,
    "update": Perm.DELIVERIES_UPDATE,
    "assign_vehicle": Perm.DELIVERIES_UPDATE,
    "arrive": Perm.DELIVERIES_UPDATE,
    "reject": Perm.DELIVERIES_UPDATE,
    "cancel": Perm.DELIVERIES_CANCEL,
    "export": Perm.DELIVERIES_EXPORT,
    "report_export": Perm.DELIVERIES_EXPORT,
}

_file_format = OpenApiParameter("file_format", str, enum=["csv", "xlsx"])
_group_by = OpenApiParameter("group_by", str, enum=list(reports.GROUPS))


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Search deliveries"),
    retrieve=extend_schema(tags=TAG, summary="Get a delivery with its timeline", responses=s.DeliveryDetailSerializer),
    create=extend_schema(
        tags=TAG,
        summary="Register a delivery",
        description="Send a new `client_request_id` (UUID) with each form submission: if the same submission "
        "arrives twice the first delivery is returned (HTTP 200) instead of a second one being created.",
        request=s.DeliveryCreateSerializer,
        responses={201: s.DeliveryDetailSerializer, 200: s.DeliveryDetailSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG,
        summary="Edit an open delivery",
        request=s.DeliveryUpdateSerializer,
        responses=s.DeliveryDetailSerializer,
    ),
)
class DeliveryViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Deliveries are never deleted: cancelled and rejected ones stay in the history."""

    filterset_class = DeliveryFilter
    search_fields = [
        "delivery_number",
        "slip_number",
        "farmer__full_name",
        "farmer__farmer_code",
        "farmer__mobile",
        "vehicle__registration_number",
    ]
    ordering_fields = ["delivery_date", "arrived_at", "created_at", "delivery_number", "accepted_weight_kg"]
    ordering = ["-delivery_date", "-id"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(_PERMISSIONS.get(self.action, Perm.DELIVERIES_VIEW))()]

    def get_queryset(self):
        return _list_queryset() if self.action in ("list", "export", "report", "report_export") else _detail_queryset()

    def get_serializer_class(self):
        return s.DeliveryListSerializer if self.action == "list" else s.DeliveryDetailSerializer

    def _detail(self, delivery, status_code=status.HTTP_200_OK):
        return Response(s.DeliveryDetailSerializer(_detail_queryset().get(pk=delivery.pk)).data, status=status_code)

    def create(self, request, *args, **kwargs):
        data = s.DeliveryCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        request_id = validated.pop("client_request_id", None)
        delivery, created = delivery_service.create_delivery(request.user, validated, request_id)
        return self._detail(delivery, status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def update(self, request, *args, **kwargs):
        delivery = self.get_object()
        data = s.DeliveryUpdateSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return self._detail(delivery_service.update_delivery(request.user, delivery, dict(data.validated_data)))

    @extend_schema(tags=TAG, summary="Assign or change the vehicle", request=s.AssignVehicleSerializer,
                   responses=s.DeliveryDetailSerializer)  # fmt: skip
    @action(detail=True, methods=["post"], url_path="assign-vehicle")
    def assign_vehicle(self, request, pk=None):
        data = s.AssignVehicleSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(delivery_service.assign_vehicle(request.user, self.get_object(), dict(data.validated_data)))

    @extend_schema(tags=TAG, summary="Record cane arrival at the factory", request=s.ArrivalSerializer,
                   responses=s.DeliveryDetailSerializer)  # fmt: skip
    @action(detail=True, methods=["post"])
    def arrive(self, request, pk=None):
        data = s.ArrivalSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(
            delivery_service.record_arrival(
                request.user, self.get_object(), data.validated_data["arrived_at"], data.validated_data["remarks"]
            )
        )

    @extend_schema(tags=TAG, summary="Reject an arrived delivery", request=s.DeliveryReasonSerializer,
                   responses=s.DeliveryDetailSerializer)  # fmt: skip
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        data = s.DeliveryReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(
            delivery_service.reject_delivery(request.user, self.get_object(), data.validated_data["reason"])
        )

    @extend_schema(tags=TAG, summary="Cancel an open delivery", request=s.DeliveryReasonSerializer,
                   responses=s.DeliveryDetailSerializer)  # fmt: skip
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        data = s.DeliveryReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(
            delivery_service.cancel_delivery(request.user, self.get_object(), data.validated_data["reason"])
        )

    @extend_schema(tags=TAG, summary="Print the delivery receipt (each print is counted)", request=None,
                   responses=s.ReceiptSerializer)  # fmt: skip
    @action(detail=True, methods=["post"])
    def receipt(self, request, pk=None):
        delivery = delivery_service.print_receipt(request.user, self.get_object())
        return Response(
            {
                "factory_name": settings.FACTORY_NAME,
                "copy_number": delivery.receipt_print_count,
                "printed_at": timezone.now(),
                "printed_by": request.user.full_name,
                "delivery": s.DeliveryDetailSerializer(_detail_queryset().get(pk=delivery.pk)).data,
            }
        )

    # ----- dashboard and reports
    @extend_schema(
        tags=TAG,
        summary="Figures for the delivery dashboard",
        parameters=[OpenApiParameter("season", int, description="Season id (default: the active season)")],
        responses=inline_serializer(
            "DeliverySummary",
            {
                "season": serializers.DictField(allow_null=True),
                "today": serializers.DictField(),
                "season_totals": serializers.DictField(),
                "daily": serializers.ListField(child=serializers.DictField()),
            },
        ),
    )
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def summary(self, request):
        return Response(delivery_summary(_season_param(request)))

    @extend_schema(
        tags=TAG,
        summary="Delivery totals grouped by day, village, variety, status…",
        parameters=[_group_by],
        responses=inline_serializer(
            "DeliveryReport",
            {
                "group_by": serializers.CharField(),
                "rows": serializers.ListField(child=serializers.DictField()),
                "totals": serializers.DictField(),
            },
        ),
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def report(self, request):
        queryset = self.filter_queryset(self.get_queryset())
        return Response(reports.build_report(queryset, request.query_params.get("group_by", "day")))

    @extend_schema(
        tags=TAG,
        summary="Export the grouped report",
        parameters=[_group_by, _file_format],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], url_path="report/export", pagination_class=None)
    def report_export(self, request):
        queryset = self.filter_queryset(self.get_queryset())
        report = reports.build_report(queryset, request.query_params.get("group_by", "day"))
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        return _download(*reports.export_report(request.user, report, fmt, _filters(request)))

    @extend_schema(
        tags=TAG,
        summary="Export the filtered delivery list",
        parameters=[_file_format],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def export(self, request):
        queryset = self.filter_queryset(self.get_queryset())
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        return _download(*reports.export_deliveries(request.user, queryset, fmt, _filters(request)))


def _filters(request) -> dict:
    return {k: v for k, v in request.query_params.items() if k not in ("file_format", "page", "page_size")}


def _season_param(request) -> Season | None:
    value = request.query_params.get("season")
    if value and value.isdigit():
        season = Season.objects.filter(pk=int(value)).first()
        if season is None:
            raise ServiceError("Season not found.", code="not_found", status_code=404)
        return season
    return Season.objects.filter(status=SeasonStatus.ACTIVE).first()


def delivery_summary(season: Season | None) -> dict:
    today = timezone.localdate()
    open_now = CaneDelivery.objects.filter(status__in=OPEN_DELIVERY_STATUSES)
    todays = CaneDelivery.objects.filter(delivery_date=today)
    today_by_status = dict(todays.values_list("status").annotate(n=Count("id")).values_list("status", "n"))
    result = {
        "season": None,
        "today": {
            "date": today.isoformat(),
            "by_status": {code: today_by_status.get(code, 0) for code in DeliveryStatus.values},
            "accepted_weight_kg": todays.aggregate(w=Sum("accepted_weight_kg"))["w"] or 0,
        },
        "open": {
            "registered": open_now.filter(status=DeliveryStatus.REGISTERED).count(),
            "at_factory": open_now.filter(status=DeliveryStatus.ARRIVED).count(),
            "registered_without_vehicle": open_now.filter(
                status=DeliveryStatus.REGISTERED, vehicle__isnull=True
            ).count(),
        },
        "season_totals": None,
        "daily": [],
    }
    if season is None:
        return result
    result["season"] = {"id": season.pk, "name": season.name, "status": season.status}
    in_season = CaneDelivery.objects.filter(season=season)
    by_status = dict(in_season.values_list("status").annotate(n=Count("id")).values_list("status", "n"))
    totals = in_season.exclude(status=DeliveryStatus.CANCELLED).aggregate(
        deliveries=Count("id"),
        farmers=Count("farmer_id", distinct=True),
        accepted=Sum("accepted_weight_kg"),
        vehicles=Count("vehicle_id", distinct=True),
    )
    result["season_totals"] = {
        "deliveries": totals["deliveries"],
        "farmers": totals["farmers"],
        "vehicles": totals["vehicles"],
        "accepted_weight_kg": totals["accepted"] or 0,
        "by_status": {code: by_status.get(code, 0) for code in DeliveryStatus.values},
    }
    since = today - timedelta(days=13)
    daily = {
        row["delivery_date"]: row
        for row in in_season.exclude(status=DeliveryStatus.CANCELLED)
        .filter(delivery_date__gte=since, delivery_date__lte=today)
        .values("delivery_date")
        .annotate(deliveries=Count("id"), accepted=Sum("accepted_weight_kg"))
    }
    result["daily"] = [
        {
            "date": (since + timedelta(days=i)).isoformat(),
            "deliveries": daily.get(since + timedelta(days=i), {}).get("deliveries", 0),
            "accepted_weight_kg": daily.get(since + timedelta(days=i), {}).get("accepted") or 0,
        }
        for i in range(14)
    ]
    return result


# --------------------------------------------------------------------------- farmer portal
class OwnDeliveriesView(APIView, StandardPagination):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="My cane deliveries",
        parameters=[OpenApiParameter("season", int), OpenApiParameter("page", int)],
        responses=s.OwnDeliverySerializer(many=True),
    )
    def get(self, request):
        qs = (
            CaneDelivery.objects.filter(farmer__user=request.user)
            .exclude(status=DeliveryStatus.CANCELLED)
            .select_related("season", "variety", "vehicle", "crop")
            .order_by("-delivery_date", "-id")
        )
        season = request.query_params.get("season")
        if season and season.isdigit():
            qs = qs.filter(season_id=int(season))
        page = self.paginate_queryset(qs, request, view=self)
        return self.get_paginated_response(s.OwnDeliverySerializer(page, many=True).data)


class OwnDeliveryDetailView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="One of my deliveries, with its weighment slip",
        responses=s.OwnDeliveryDetailSerializer,
    )
    def get(self, request, delivery_id: int):
        from django.shortcuts import get_object_or_404

        # Scoped to the signed-in farmer: another farmer's delivery id simply does not exist here.
        delivery = get_object_or_404(
            CaneDelivery.objects.select_related("season", "variety", "vehicle", "transporter", "crop").exclude(
                status=DeliveryStatus.CANCELLED
            ),
            pk=delivery_id,
            farmer__user=request.user,
        )
        return Response(s.OwnDeliveryDetailSerializer(delivery).data)
