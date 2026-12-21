from rest_framework.routers import SimpleRouter

from .views import AuditLogViewSet

router = SimpleRouter(trailing_slash="/?")
router.register("", AuditLogViewSet, basename="audit-log")
urlpatterns = router.urls
