from django.urls import path
from rest_framework.routers import SimpleRouter

from .admin_views import ChannelStatusView, DeliveryViewSet, EventSettingsView
from .views import NotificationViewSet

admin_router = SimpleRouter(trailing_slash="/?")
admin_router.register("deliveries", DeliveryViewSet, basename="notification-delivery")

router = SimpleRouter(trailing_slash="/?")
router.register("", NotificationViewSet, basename="notification")

# Administration routes first: "settings" and "deliveries" must not be read as notification ids.
urlpatterns = [
    path("settings/channels/", ChannelStatusView.as_view(), name="notification-channels"),
    path("settings/events/", EventSettingsView.as_view(), name="notification-events"),
    *admin_router.urls,
    *router.urls,
]
