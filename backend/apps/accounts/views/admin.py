"""User, role and permission administration."""

import django_filters
from django.db.models import Count, Prefetch
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.generics import ListAPIView
from rest_framework.response import Response

from .. import serializers as s
from ..constants import Perm, Portal
from ..models import Permission, Role, RolePermission, User
from ..permissions import HasPermission, IsStaffUser
from ..services import password_service, role_service, user_service
from .auth import photo_response

TAG_USERS = ["Users"]
TAG_ROLES = ["Roles & permissions"]


class UserFilter(django_filters.FilterSet):
    role = django_filters.CharFilter(field_name="role__code")
    portal = django_filters.ChoiceFilter(field_name="role__portal", choices=Portal.choices)
    is_active = django_filters.BooleanFilter()

    class Meta:
        model = User
        fields = ["role", "portal", "is_active"]


@extend_schema_view(
    list=extend_schema(tags=TAG_USERS, summary="List users"),
    retrieve=extend_schema(tags=TAG_USERS, summary="Get a user", responses=s.UserDetailSerializer),
    create=extend_schema(
        tags=TAG_USERS, summary="Create a user", request=s.UserCreateSerializer, responses={201: s.UserDetailSerializer}
    ),
    partial_update=extend_schema(
        tags=TAG_USERS, summary="Update a user", request=s.UserUpdateSerializer, responses=s.UserDetailSerializer
    ),
)
class UserViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Users are never deleted: deactivate them instead so history stays intact."""

    queryset = User.objects.select_related("role", "created_by").all()
    filterset_class = UserFilter
    search_fields = ["username", "full_name", "email", "mobile"]
    ordering_fields = ["full_name", "username", "created_at", "last_login"]
    ordering = ["full_name"]
    http_method_names = ["get", "post", "patch", "put", "head", "options"]

    _action_permissions = {
        "list": Perm.USERS_VIEW,
        "retrieve": Perm.USERS_VIEW,
        "create": Perm.USERS_CREATE,
        "partial_update": Perm.USERS_UPDATE,
        "update": Perm.USERS_UPDATE,
        "activate": Perm.USERS_DEACTIVATE,
        "deactivate": Perm.USERS_DEACTIVATE,
        "set_password": Perm.USERS_RESET_PASSWORD,
        "permissions": Perm.USERS_VIEW,
        "photo": Perm.USERS_VIEW,
    }

    def get_permissions(self):
        code = self._action_permissions.get(self.action, Perm.USERS_VIEW)
        if self.action == "permissions" and self.request.method == "PUT":
            code = Perm.USERS_MANAGE_PERMISSIONS
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_serializer_class(self):
        if self.action == "list":
            return s.UserListSerializer
        if self.action == "create":
            return s.UserCreateSerializer
        if self.action in ("update", "partial_update"):
            return s.UserUpdateSerializer
        return s.UserDetailSerializer

    def create(self, request, *args, **kwargs):
        data = s.UserCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = user_service.create_user(request.user, **data.validated_data)
        return Response(s.UserDetailSerializer(user).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        user = self.get_object()
        data = s.UserUpdateSerializer(instance=user, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        user = user_service.update_user(request.user, user, **data.validated_data)
        return Response(s.UserDetailSerializer(user).data)

    @extend_schema(
        tags=TAG_USERS, summary="A user's profile photo", responses={(200, "image/jpeg"): OpenApiTypes.BINARY}
    )
    @action(detail=True, methods=["get"])
    def photo(self, request, pk=None):
        return photo_response(self.get_object())

    @extend_schema(tags=TAG_USERS, summary="Re-activate a user", request=None, responses=s.UserDetailSerializer)
    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        user = user_service.set_active(request.user, self.get_object(), True)
        return Response(s.UserDetailSerializer(user).data)

    @extend_schema(
        tags=TAG_USERS,
        summary="Deactivate a user and end their sessions",
        request=None,
        responses=s.UserDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        user = user_service.set_active(request.user, self.get_object(), False)
        return Response(s.UserDetailSerializer(user).data)

    @extend_schema(
        tags=TAG_USERS,
        summary="Set a temporary password for a user",
        request=s.AdminSetPasswordSerializer,
        responses=s.DetailResponseSerializer,
    )
    @action(detail=True, methods=["post"], url_path="set-password")
    def set_password(self, request, pk=None):
        user = self.get_object()
        data = s.AdminSetPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        password_service.set_password_by_admin(
            request.user, user, data.validated_data["password"], require_change=data.validated_data["require_change"]
        )
        return Response({"detail": "Password updated. The user's existing sessions were signed out."})

    @extend_schema(
        tags=TAG_USERS,
        summary="Get or replace a user's permission overrides",
        request=s.PermissionOverridesUpdateSerializer,
        responses=s.PermissionOverrideSerializer(many=True),
        methods=["GET", "PUT"],
    )
    @action(detail=True, methods=["get", "put"], pagination_class=None, filterset_class=None)
    def permissions(self, request, pk=None):
        user = self.get_object()
        if request.method == "PUT":
            data = s.PermissionOverridesUpdateSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            user_service.set_permission_overrides(request.user, user, data.validated_data["overrides"])
        overrides = user.permission_overrides.select_related("permission", "granted_by")
        return Response(s.PermissionOverrideSerializer(overrides, many=True).data)


@extend_schema_view(
    list=extend_schema(tags=TAG_ROLES, summary="List roles with their permissions"),
    retrieve=extend_schema(tags=TAG_ROLES, summary="Get a role"),
)
class RoleViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = s.RoleSerializer
    pagination_class = None
    filter_backends = []

    def get_queryset(self):
        return Role.objects.annotate(user_count=Count("users")).prefetch_related(
            Prefetch("role_permissions", queryset=RolePermission.objects.select_related("permission"))
        )

    def get_permissions(self):
        code = Perm.ROLES_MANAGE if self.action == "set_permissions" else Perm.ROLES_VIEW
        return [IsStaffUser(), HasPermission.require(code)()]

    @extend_schema(
        tags=TAG_ROLES,
        summary="Replace the permissions granted to a role",
        request=s.RolePermissionsUpdateSerializer,
        responses=s.RoleSerializer,
    )
    @action(detail=True, methods=["put"], url_path="permissions")
    def set_permissions(self, request, pk=None):
        role = self.get_object()
        data = s.RolePermissionsUpdateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        role_service.set_role_permissions(request.user, role, data.validated_data["permissions"])
        return Response(self.get_serializer(self.get_queryset().get(pk=role.pk)).data)


@extend_schema(tags=TAG_ROLES, summary="Permission catalog")
class PermissionListView(ListAPIView):
    serializer_class = s.PermissionSerializer
    queryset = Permission.objects.all()
    pagination_class = None
    filter_backends = []

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(Perm.ROLES_VIEW)()]
