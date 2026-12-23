from rest_framework.routers import SimpleRouter

from .views import SeasonViewSet

router = SimpleRouter()
router.register("seasons", SeasonViewSet, basename="season")

urlpatterns = router.urls
