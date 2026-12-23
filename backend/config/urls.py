from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView

api_v1 = [
    path("", include("apps.core.urls")),
    path("auth/", include("apps.accounts.urls.auth")),
    path("", include("apps.accounts.urls.admin")),
    path("audit-logs/", include("apps.audit.urls")),
    path("notifications/", include("apps.notifications.urls")),
    path("locations/", include("apps.locations.urls")),
    path("", include("apps.farmers.urls")),
    path("", include("apps.seasons.urls")),
    path("", include("apps.land.urls")),
    path("", include("apps.procurement.urls")),
    path("", include("apps.weighbridge.urls")),
    path("", include("apps.finance.urls")),
    path("", include("apps.support.urls")),
    path("", include("apps.reports.urls")),
    path("schema/", SpectacularAPIView.as_view(api_version="v1"), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="v1:schema"), name="swagger-ui"),
    path("redoc/", SpectacularRedocView.as_view(url_name="v1:schema"), name="redoc"),
]

urlpatterns = [
    path("api/v1/", include((api_v1, "v1"))),
]

handler400 = "apps.core.views.json_400"
handler403 = "apps.core.views.json_403"
handler404 = "apps.core.views.json_404"
handler500 = "apps.core.views.json_500"
