from django.urls import path
from rest_framework.routers import SimpleRouter

from ..views.admin import PermissionListView, RoleViewSet, UserViewSet

router = SimpleRouter(trailing_slash="/?")
router.register("users", UserViewSet, basename="user")
router.register("roles", RoleViewSet, basename="role")

urlpatterns = [path("permissions/", PermissionListView.as_view(), name="permission-list"), *router.urls]
