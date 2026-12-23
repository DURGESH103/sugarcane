"""Land, crop and master-data APIs."""

from datetime import timedelta

import django_filters
from django.db.models import Count, Prefetch, Q, Sum
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsFarmer, IsStaffUser
from apps.core.exceptions import ServiceError
from apps.seasons.models import Season, SeasonStatus

from . import serializers as s
from .models import (
    CropRegistration,
    CropStatus,
    CropType,
    IrrigationType,
    LandRecord,
)
from .services import crops as crop_service
from .services import land as land_service
from .services import masters

TAG_MASTERS = ["Land masters"]
TAG_LAND = ["Land"]
TAG_CROPS = ["Crops"]
TAG_PORTAL = ["Farmer portal"]


def _multi(queryset, field: str, value: str, valid):
    values = [part.strip().upper() for part in value.split(",") if part.strip()]
    values = [v for v in values if v in valid]
    return queryset.filter(**{f"{field}__in": values}) if values else queryset.none()


# --------------------------------------------------------------------------- masters
class _MasterViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Readable by every staff member (forms need the lists); changed with ``varieties.manage``."""

    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]
    write_serializer_class = None
    save_fn = None

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsStaffUser(), HasPermission.require(Perm.VARIETIES_MANAGE)()]

    def get_queryset(self):
        qs = self.serializer_class.Meta.model.objects.all()
        if self.request.method == "GET" and self.request.query_params.get("include_inactive") != "true":
            qs = qs.filter(is_active=True)
        return qs

    def create(self, request, *args, **kwargs):
        data = self.write_serializer_class(data=request.data)
        data.is_valid(raise_exception=True)
        obj = type(self).save_fn(request.user, dict(data.validated_data))
        return Response(self.serializer_class(obj).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        data = self.write_serializer_class(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        obj = type(self).save_fn(request.user, dict(data.validated_data), instance)
        return Response(self.serializer_class(obj).data)

    def get_object(self):
        obj = self.serializer_class.Meta.model.objects.filter(pk=self.kwargs["pk"]).first()
        if obj is None:
            raise ServiceError("Not found.", code="not_found", status_code=404)
        return obj


_include_inactive = OpenApiParameter("include_inactive", bool, description="Include records no longer in use")


@extend_schema_view(
    list=extend_schema(tags=TAG_MASTERS, summary="List cane varieties", parameters=[_include_inactive]),
    create=extend_schema(
        tags=TAG_MASTERS,
        summary="Add a cane variety",
        request=s.CaneVarietyWriteSerializer,
        responses={201: s.CaneVarietySerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_MASTERS,
        summary="Edit or retire a cane variety",
        request=s.CaneVarietyWriteSerializer,
        responses=s.CaneVarietySerializer,
    ),
)
class CaneVarietyViewSet(_MasterViewSet):
    serializer_class = s.CaneVarietySerializer
    write_serializer_class = s.CaneVarietyWriteSerializer
    save_fn = staticmethod(masters.save_variety)
    search_fields = ["code", "name"]


@extend_schema_view(
    list=extend_schema(tags=TAG_MASTERS, summary="List land area units", parameters=[_include_inactive]),
    create=extend_schema(
        tags=TAG_MASTERS,
        summary="Add a local area unit",
        request=s.AreaUnitWriteSerializer,
        responses={201: s.AreaUnitSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_MASTERS,
        summary="Edit or retire a local area unit",
        request=s.AreaUnitWriteSerializer,
        responses=s.AreaUnitSerializer,
    ),
)
class AreaUnitViewSet(_MasterViewSet):
    serializer_class = s.AreaUnitSerializer
    write_serializer_class = s.AreaUnitWriteSerializer
    save_fn = staticmethod(masters.save_unit)
    search_fields = ["code", "name"]


# --------------------------------------------------------------------------- land
class LandFilter(django_filters.FilterSet):
    state = django_filters.ChoiceFilter(
        method="filter_state",
        choices=[("active", "Active"), ("archived", "Archived"), ("all", "All")],
        help_text="active (default), archived or all",
    )
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    village = django_filters.NumberFilter(field_name="village_id")
    taluka = django_filters.NumberFilter(field_name="village__taluka_id")
    district = django_filters.NumberFilter(field_name="village__taluka__district_id")
    area_unit = django_filters.NumberFilter(field_name="area_unit_id")
    irrigation_type = django_filters.ChoiceFilter(choices=IrrigationType.choices)
    season = django_filters.NumberFilter(method="filter_season", help_text="Has a crop registered in this season")
    variety = django_filters.NumberFilter(method="filter_variety", help_text="Has an open crop of this variety")
    has_open_crop = django_filters.BooleanFilter(method="filter_open_crop")

    class Meta:
        model = LandRecord
        fields = ["farmer", "village", "taluka", "district", "area_unit", "irrigation_type"]

    def filter_state(self, queryset, name, value):
        if value == "archived":
            return queryset.filter(is_active=False)
        if value == "all":
            return queryset
        return queryset.filter(is_active=True)

    def filter_queryset(self, queryset):
        if not self.data.get("state"):
            queryset = queryset.filter(is_active=True)
        return super().filter_queryset(queryset)

    def filter_season(self, queryset, name, value):
        return queryset.filter(
            pk__in=CropRegistration.objects.filter(season_id=value)
            .exclude(status=CropStatus.CANCELLED)
            .values("land_id")
        )

    def filter_variety(self, queryset, name, value):
        return queryset.filter(
            pk__in=CropRegistration.objects.filter(
                variety_id=value, status__in=[CropStatus.REGISTERED, CropStatus.HARVESTING]
            ).values("land_id")
        )

    def filter_open_crop(self, queryset, name, value):
        open_land = CropRegistration.objects.filter(status__in=[CropStatus.REGISTERED, CropStatus.HARVESTING]).values(
            "land_id"
        )
        return queryset.filter(pk__in=open_land) if value else queryset.exclude(pk__in=open_land)


def _crop_prefetch():
    return Prefetch(
        "crops",
        queryset=CropRegistration.objects.select_related("season", "variety").order_by("-season__start_date", "-id"),
    )


def _land_queryset():
    return LandRecord.objects.select_related(
        "farmer__village", "village__taluka__district__state", "area_unit", "created_by", "archived_by"
    ).prefetch_related(_crop_prefetch())


_LAND_PERMISSIONS = {
    "create": Perm.LAND_MANAGE,
    "partial_update": Perm.LAND_MANAGE,
    "update": Perm.LAND_MANAGE,
    "archive": Perm.LAND_MANAGE,
    "restore": Perm.LAND_MANAGE,
}


@extend_schema_view(
    list=extend_schema(tags=TAG_LAND, summary="Search land records"),
    retrieve=extend_schema(
        tags=TAG_LAND, summary="Get a land record with its crop history", responses=s.LandDetailSerializer
    ),
    create=extend_schema(
        tags=TAG_LAND,
        summary="Add a land record",
        request=s.LandWriteSerializer,
        responses={201: s.LandDetailSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_LAND, summary="Edit a land record", request=s.LandWriteSerializer, responses=s.LandDetailSerializer
    ),
)
class LandViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Land records are archived, never deleted."""

    filterset_class = LandFilter
    search_fields = [
        "survey_number",
        "khata_number",
        "farmer__full_name",
        "farmer__farmer_code",
        "farmer__mobile",
        "village__name",
    ]
    ordering_fields = ["created_at", "survey_number", "area_hectares"]
    ordering = ["-created_at"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(_LAND_PERMISSIONS.get(self.action, Perm.LAND_VIEW))()]

    def filter_queryset(self, queryset):
        # List filters (such as "active only" by default) never hide a record opened by id.
        return queryset if self.detail else super().filter_queryset(queryset)

    def get_queryset(self):
        return _land_queryset()

    def get_serializer_class(self):
        return s.LandRecordSerializer if self.action == "list" else s.LandDetailSerializer

    def _detail(self, land, status_code=status.HTTP_200_OK):
        return Response(s.LandDetailSerializer(_land_queryset().get(pk=land.pk)).data, status=status_code)

    def create(self, request, *args, **kwargs):
        data = s.LandWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        farmer = validated.pop("farmer", None)
        if farmer is None:
            raise serializers.ValidationError({"farmer": ["Choose the farmer."]})
        return self._detail(land_service.create_land(request.user, farmer, validated), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        land = self.get_object()
        data = s.LandWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        validated.pop("farmer", None)  # land cannot move to another farmer
        return self._detail(land_service.update_land(request.user, land, validated))

    @extend_schema(tags=TAG_LAND, summary="Archive a land record", request=s.LandReasonSerializer)
    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        data = s.LandReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(land_service.archive_land(request.user, self.get_object(), data.validated_data["reason"]))

    @extend_schema(tags=TAG_LAND, summary="Restore an archived land record", request=None)
    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        return self._detail(land_service.restore_land(request.user, self.get_object()))

    @extend_schema(
        tags=TAG_LAND,
        summary="Figures for the land dashboard",
        parameters=[OpenApiParameter("season", int, description="Season id (default: the active season)")],
        responses=inline_serializer(
            "LandSummary",
            {
                "season": serializers.DictField(allow_null=True),
                "land": serializers.DictField(),
                "crops": serializers.DictField(),
                "by_variety": serializers.ListField(child=serializers.DictField()),
            },
        ),
    )
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def summary(self, request):
        return Response(land_summary(_season_param(request)))


def _season_param(request) -> Season | None:
    value = request.query_params.get("season")
    if value and value.isdigit():
        season = Season.objects.filter(pk=int(value)).first()
        if season is None:
            raise ServiceError("Season not found.", code="not_found", status_code=404)
        return season
    return Season.objects.filter(status=SeasonStatus.ACTIVE).first()


def land_summary(season: Season | None) -> dict:
    active = LandRecord.objects.filter(is_active=True)
    land_totals = active.aggregate(
        records=Count("id"),
        farmers=Count("farmer_id", distinct=True),
        hectares=Sum("area_hectares"),
        unconverted=Count("id", filter=Q(area_hectares__isnull=True)),
    )
    result = {
        "season": None,
        "land": {
            "active_records": land_totals["records"],
            "farmers_with_land": land_totals["farmers"],
            "total_hectares": land_totals["hectares"] or 0,
            "records_without_hectares": land_totals["unconverted"],
            "archived_records": LandRecord.objects.filter(is_active=False).count(),
        },
        "crops": {"by_status": {code: 0 for code in CropStatus.values}, "total": 0, "planted_hectares": 0},
        "by_variety": [],
    }
    if season is None:
        return result
    result["season"] = {"id": season.pk, "name": season.name, "status": season.status}
    crops = CropRegistration.objects.filter(season=season)
    by_status = dict(crops.values_list("status").annotate(n=Count("id")).values_list("status", "n"))
    live = crops.exclude(status=CropStatus.CANCELLED)
    today = timezone.localdate()
    totals = live.aggregate(
        hectares=Sum("planted_area_hectares"),
        unconverted=Count("id", filter=Q(planted_area_hectares__isnull=True)),
        farmers=Count("farmer_id", distinct=True),
        due_30=Count(
            "id",
            filter=Q(
                status=CropStatus.REGISTERED,
                expected_harvest_date__gte=today,
                expected_harvest_date__lte=today + timedelta(days=30),
            ),
        ),
        overdue=Count("id", filter=Q(status=CropStatus.REGISTERED, expected_harvest_date__lt=today)),
        ratoon=Count("id", filter=Q(crop_type=CropType.RATOON)),
    )
    result["crops"] = {
        "by_status": {code: by_status.get(code, 0) for code in CropStatus.values},
        "total": sum(by_status.values()),
        "planted_hectares": totals["hectares"] or 0,
        "crops_without_hectares": totals["unconverted"],
        "farmers": totals["farmers"],
        "harvest_due_30_days": totals["due_30"],
        "harvest_overdue": totals["overdue"],
        "ratoon": totals["ratoon"],
    }
    result["by_variety"] = [
        {
            "variety_id": row["variety_id"],
            "code": row["variety__code"],
            "name": row["variety__name"],
            "crops": row["crops"],
            "hectares": row["hectares"] or 0,
        }
        for row in live.values("variety_id", "variety__code", "variety__name")
        .annotate(crops=Count("id"), hectares=Sum("planted_area_hectares"))
        .order_by("-hectares", "-crops")
    ]
    return result


# --------------------------------------------------------------------------- crops
class CropFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status", help_text="One status or a comma-separated list")
    season = django_filters.NumberFilter(field_name="season_id")
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    land = django_filters.NumberFilter(field_name="land_id")
    variety = django_filters.NumberFilter(field_name="variety_id")
    village = django_filters.NumberFilter(field_name="land__village_id")
    taluka = django_filters.NumberFilter(field_name="land__village__taluka_id")
    district = django_filters.NumberFilter(field_name="land__village__taluka__district_id")
    crop_type = django_filters.ChoiceFilter(choices=CropType.choices)
    planted_from = django_filters.DateFilter(field_name="planting_date", lookup_expr="gte")
    planted_to = django_filters.DateFilter(field_name="planting_date", lookup_expr="lte")
    harvest_from = django_filters.DateFilter(field_name="expected_harvest_date", lookup_expr="gte")
    harvest_to = django_filters.DateFilter(field_name="expected_harvest_date", lookup_expr="lte")

    class Meta:
        model = CropRegistration
        fields = ["season", "farmer", "land", "variety", "crop_type"]

    def filter_status(self, queryset, name, value):
        return _multi(queryset, "status", value, CropStatus.values)


def _crop_queryset():
    return CropRegistration.objects.select_related(
        "land__village", "land__area_unit", "farmer__village", "season", "variety"
    ).annotate(delivery_count=Count("deliveries", filter=~Q(deliveries__status="CANCELLED"), distinct=True))


_CROP_PERMISSIONS = {
    "create": Perm.LAND_MANAGE,
    "partial_update": Perm.LAND_MANAGE,
    "update": Perm.LAND_MANAGE,
    "start_harvest": Perm.LAND_MANAGE,
    "complete_harvest": Perm.LAND_MANAGE,
    "cancel": Perm.LAND_MANAGE,
    "reopen": Perm.LAND_MANAGE,
}


@extend_schema_view(
    list=extend_schema(tags=TAG_CROPS, summary="Search crop registrations"),
    retrieve=extend_schema(tags=TAG_CROPS, summary="Get a crop registration"),
    create=extend_schema(
        tags=TAG_CROPS,
        summary="Register a crop (or record a past season's crop)",
        request=s.CropWriteSerializer,
        responses={201: s.CropSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG_CROPS, summary="Edit a crop registration", request=s.CropWriteSerializer, responses=s.CropSerializer
    ),
)
class CropViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = s.CropSerializer
    filterset_class = CropFilter
    search_fields = [
        "registration_number",
        "farmer__full_name",
        "farmer__farmer_code",
        "farmer__mobile",
        "land__survey_number",
        "variety__code",
    ]
    ordering_fields = ["planting_date", "expected_harvest_date", "created_at", "planted_area_hectares"]
    ordering = ["-planting_date", "-id"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(_CROP_PERMISSIONS.get(self.action, Perm.LAND_VIEW))()]

    def get_queryset(self):
        return _crop_queryset()

    def _detail(self, crop, status_code=status.HTTP_200_OK):
        return Response(s.CropSerializer(_crop_queryset().get(pk=crop.pk)).data, status=status_code)

    def create(self, request, *args, **kwargs):
        data = s.CropWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        errors = {}
        if not validated.get("land"):
            errors["land"] = ["Choose the land."]
        if not validated.get("season"):
            errors["season"] = ["Choose the season."]
        if errors:
            raise serializers.ValidationError(errors)
        land = validated.pop("land")
        return self._detail(crop_service.register_crop(request.user, land, validated), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        crop = self.get_object()
        data = s.CropWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        validated = {k: v for k, v in data.validated_data.items() if k in crop_service.EDITABLE_FIELDS}
        return self._detail(crop_service.update_crop(request.user, crop, validated))

    @extend_schema(tags=TAG_CROPS, summary="Status history", responses=s.CropHistorySerializer(many=True))
    @action(detail=True, methods=["get"], pagination_class=None, filterset_class=None)
    def history(self, request, pk=None):
        return Response(s.CropHistorySerializer(self.get_object().status_history.all(), many=True).data)

    def _dated(self, request, fn):
        data = s.CropDateActionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(
            fn(request.user, self.get_object(), data.validated_data["date"], data.validated_data["remarks"])
        )

    @extend_schema(
        tags=TAG_CROPS, summary="Mark harvest started", request=s.CropDateActionSerializer, responses=s.CropSerializer
    )
    @action(detail=True, methods=["post"], url_path="start-harvest")
    def start_harvest(self, request, pk=None):
        return self._dated(request, crop_service.start_harvest)

    @extend_schema(
        tags=TAG_CROPS, summary="Mark harvest completed", request=s.CropDateActionSerializer, responses=s.CropSerializer
    )
    @action(detail=True, methods=["post"], url_path="complete-harvest")
    def complete_harvest(self, request, pk=None):
        return self._dated(request, crop_service.complete_harvest)

    @extend_schema(
        tags=TAG_CROPS, summary="Cancel a crop registration", request=s.LandReasonSerializer, responses=s.CropSerializer
    )
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        data = s.LandReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(crop_service.cancel_crop(request.user, self.get_object(), data.validated_data["reason"]))

    @extend_schema(
        tags=TAG_CROPS, summary="Reopen a harvested crop", request=s.LandReasonSerializer, responses=s.CropSerializer
    )
    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        data = s.LandReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(crop_service.reopen_harvest(request.user, self.get_object(), data.validated_data["reason"]))


# --------------------------------------------------------------------------- farmer portal
class OwnLandView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="My land and crops", responses=s.OwnLandSerializer(many=True))
    def get(self, request):
        land = (
            LandRecord.objects.filter(farmer__user=request.user, is_active=True)
            .select_related("village__taluka__district__state", "area_unit")
            .prefetch_related(
                Prefetch(
                    "crops",
                    queryset=CropRegistration.objects.exclude(status=CropStatus.CANCELLED)
                    .select_related("season", "variety")
                    .order_by("-season__start_date", "-id"),
                )
            )
            .order_by("village__name", "survey_number")
        )
        return Response(s.OwnLandSerializer(land, many=True).data)
