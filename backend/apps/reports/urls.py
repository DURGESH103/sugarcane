from django.urls import path

from .views import (
    AnalyticsOverviewView,
    FactoryLogoView,
    FactoryProfileView,
    ReportCatalogView,
    ReportExportView,
    ReportView,
)

urlpatterns = [
    path("analytics/overview/", AnalyticsOverviewView.as_view(), name="analytics-overview"),
    path("reports/", ReportCatalogView.as_view(), name="report-catalog"),
    path("reports/<slug:key>/", ReportView.as_view(), name="report-run"),
    path("reports/<slug:key>/export/", ReportExportView.as_view(), name="report-export"),
    path("settings/factory/", FactoryProfileView.as_view(), name="factory-profile"),
    path("settings/factory/logo/", FactoryLogoView.as_view(), name="factory-logo"),
]
