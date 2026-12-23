from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("transporters", views.TransporterViewSet, basename="transporter")
router.register("vehicles", views.VehicleViewSet, basename="vehicle")
router.register("deliveries", views.DeliveryViewSet, basename="delivery")

urlpatterns = [
    path("farmer/me/deliveries/", views.OwnDeliveriesView.as_view(), name="farmer-me-deliveries"),
    path("farmer/me/deliveries/<int:delivery_id>/", views.OwnDeliveryDetailView.as_view(), name="farmer-me-delivery"),
    *router.urls,
]
