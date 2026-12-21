from rest_framework.routers import SimpleRouter

from .views import DistrictViewSet, StateViewSet, TalukaViewSet, VillageViewSet

router = SimpleRouter()
router.register("states", StateViewSet, basename="location-state")
router.register("districts", DistrictViewSet, basename="location-district")
router.register("talukas", TalukaViewSet, basename="location-taluka")
router.register("villages", VillageViewSet, basename="location-village")

urlpatterns = router.urls
