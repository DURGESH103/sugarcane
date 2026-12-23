"""Factory seasons: any staff member can read them; ``seasons.manage`` changes them."""

from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsStaffUser

from . import serializers as s
from . import services
from .models import Season, SeasonStatus

TAG = ["Seasons"]


@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="List factory seasons",
        parameters=[OpenApiParameter("status", str, enum=SeasonStatus.values)],
    ),
    retrieve=extend_schema(tags=TAG, summary="Get a season"),
    create=extend_schema(
        tags=TAG, summary="Add a season", request=s.SeasonWriteSerializer, responses={201: s.SeasonSerializer}
    ),
    partial_update=extend_schema(
        tags=TAG, summary="Edit a season", request=s.SeasonWriteSerializer, responses=s.SeasonSerializer
    ),
)
class SeasonViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = s.SeasonSerializer
    pagination_class = None
    filterset_fields = ["status"]
    search_fields = ["name", "code"]
    ordering = ["-start_date"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsStaffUser(), HasPermission.require(Perm.SEASONS_MANAGE)()]

    def get_queryset(self):
        return Season.objects.all()

    def create(self, request, *args, **kwargs):
        data = s.SeasonWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        season = services.save_season(request.user, dict(data.validated_data))
        return Response(s.SeasonSerializer(season).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        data = s.SeasonWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return Response(
            s.SeasonSerializer(services.save_season(request.user, dict(data.validated_data), instance)).data
        )

    @extend_schema(tags=TAG, summary="Open a planned season", request=s.SeasonRemarksSerializer)
    @action(detail=True, methods=["post"], url_path="open")
    def open_season(self, request, pk=None):
        data = s.SeasonRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        season = services.open_season(request.user, self.get_object(), data.validated_data["remarks"])
        return Response(s.SeasonSerializer(season).data)

    @extend_schema(tags=TAG, summary="Close the active season", request=s.SeasonRemarksSerializer)
    @action(detail=True, methods=["post"], url_path="close")
    def close_season(self, request, pk=None):
        data = s.SeasonRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        season = services.close_season(request.user, self.get_object(), data.validated_data["remarks"])
        return Response(s.SeasonSerializer(season).data)

    @extend_schema(tags=TAG, summary="Reopen a closed season", request=s.SeasonReasonSerializer)
    @action(detail=True, methods=["post"], url_path="reopen")
    def reopen_season(self, request, pk=None):
        data = s.SeasonReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        season = services.reopen_season(request.user, self.get_object(), data.validated_data["reason"])
        return Response(s.SeasonSerializer(season).data)
