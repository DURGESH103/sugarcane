from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("weighbridge/devices", views.DeviceViewSet, basename="weighbridge-device")
router.register("weighments", views.WeighmentViewSet, basename="weighment")
router.register("weighment-corrections", views.CorrectionViewSet, basename="weighment-correction")

urlpatterns = [
    path("weighbridge/agent/config/", views.AgentConfigView.as_view(), name="weighbridge-agent-config"),
    path("weighbridge/agent/readings/", views.AgentReadingsView.as_view(), name="weighbridge-agent-readings"),
    path("weighbridge/agent/heartbeat/", views.AgentHeartbeatView.as_view(), name="weighbridge-agent-heartbeat"),
    path("weighbridge/agent/events/", views.AgentEventsView.as_view(), name="weighbridge-agent-events"),
    *router.urls,
]
