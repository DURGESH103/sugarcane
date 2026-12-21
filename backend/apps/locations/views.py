"""Address lists (public, for the registration wizard) and taluka/village management (staff)."""

from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsStaffUser

from . import serializers as s
from .models import District, State, Taluka, Village
from .services import save_taluka, save_village

TAG = ["Locations"]


def _int_param(request, name):
    value = request.query_params.get(name)
    return int(value) if value and value.isdigit() else None


class _PublicReadMixin:
    """Lists are readable without signing in; changes need ``locations.manage``."""

    pagination_class = None

    def initialize_request(self, request, *args, **kwargs):
        req = super().initialize_request(request, *args, **kwargs)
        if request.method in ("GET", "HEAD", "OPTIONS"):
            # Anonymous reads: an expired bearer token sent by the app must not turn them into 401s.
            req.authenticators = ()
        return req

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [AllowAny()]
        return [IsStaffUser(), HasPermission.require(Perm.LOCATIONS_MANAGE)()]


@extend_schema_view(list=extend_schema(tags=TAG, summary="List states and union territories"))
class StateViewSet(_PublicReadMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = State.objects.all()
    serializer_class = s.StateSerializer


@extend_schema_view(
    list=extend_schema(
        tags=TAG, summary="List districts", parameters=[OpenApiParameter("state", int, description="State id")]
    )
)
class DistrictViewSet(_PublicReadMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = s.DistrictSerializer

    def get_queryset(self):
        qs = District.objects.all()
        state = _int_param(self.request, "state")
        return qs.filter(state_id=state) if state else qs


@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="List talukas",
        parameters=[
            OpenApiParameter("district", int, description="District id"),
            OpenApiParameter("include_inactive", bool, description="Staff: include inactive talukas"),
        ],
    ),
    create=extend_schema(
        tags=TAG, summary="Add a taluka", request=s.TalukaWriteSerializer, responses=s.TalukaSerializer
    ),
    partial_update=extend_schema(
        tags=TAG,
        summary="Rename or (de)activate a taluka",
        request=s.TalukaWriteSerializer,
        responses=s.TalukaSerializer,
    ),
)
class TalukaViewSet(
    _PublicReadMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet
):
    serializer_class = s.TalukaSerializer
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        qs = Taluka.objects.all()
        if self.request.method == "GET":
            district = _int_param(self.request, "district")
            if district:
                qs = qs.filter(district_id=district)
            if self.request.query_params.get("include_inactive") != "true":
                qs = qs.filter(is_active=True)
        return qs

    def create(self, request, *args, **kwargs):
        data = s.TalukaWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        taluka = save_taluka(request.user, data.validated_data)
        return Response(s.TalukaSerializer(taluka).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        data = s.TalukaWriteSerializer(instance, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return Response(s.TalukaSerializer(save_taluka(request.user, data.validated_data, instance)).data)


@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="List villages",
        parameters=[
            OpenApiParameter("taluka", int, description="Taluka id"),
            OpenApiParameter("district", int, description="District id"),
            OpenApiParameter("search", str, description="Village name contains"),
            OpenApiParameter("include_inactive", bool, description="Staff: include inactive villages"),
        ],
    ),
    create=extend_schema(
        tags=TAG, summary="Add a village", request=s.VillageWriteSerializer, responses=s.VillageSerializer
    ),
    partial_update=extend_schema(
        tags=TAG,
        summary="Edit or (de)activate a village",
        request=s.VillageWriteSerializer,
        responses=s.VillageSerializer,
    ),
)
class VillageViewSet(
    _PublicReadMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet
):
    serializer_class = s.VillageSerializer
    http_method_names = ["get", "post", "patch", "head", "options"]
    MAX_RESULTS = 500

    def get_queryset(self):
        qs = Village.objects.select_related("taluka__district__state")
        if self.request.method != "GET":
            return qs
        params = self.request.query_params
        taluka = _int_param(self.request, "taluka")
        district = _int_param(self.request, "district")
        if taluka:
            qs = qs.filter(taluka_id=taluka)
        if district:
            qs = qs.filter(taluka__district_id=district)
        search = (params.get("search") or "").strip()
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(pincode=search))
        if params.get("include_inactive") != "true":
            qs = qs.filter(is_active=True, taluka__is_active=True)
        if not (taluka or district or search):
            return qs.none()  # never dump every village; the client must narrow the list
        return qs

    def list(self, request, *args, **kwargs):
        rows = list(self.get_queryset()[: self.MAX_RESULTS])
        return Response(s.VillageSerializer(rows, many=True).data)

    def create(self, request, *args, **kwargs):
        data = s.VillageWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        village = save_village(request.user, data.validated_data)
        return Response(s.VillageSerializer(village).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        data = s.VillageWriteSerializer(instance, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return Response(s.VillageSerializer(save_village(request.user, data.validated_data, instance)).data)
