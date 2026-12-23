from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("cane-varieties", views.CaneVarietyViewSet, basename="cane-variety")
router.register("area-units", views.AreaUnitViewSet, basename="area-unit")
router.register("land", views.LandViewSet, basename="land")
router.register("crops", views.CropViewSet, basename="crop")

urlpatterns = [
    path("farmer/me/land/", views.OwnLandView.as_view(), name="farmer-me-land"),
    *router.urls,
]
