from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("finance/rates", views.CaneRateViewSet, basename="finance-rate")
router.register("finance/advances", views.AdvanceViewSet, basename="finance-advance")
router.register("finance/deductions", views.DeductionViewSet, basename="finance-deduction")
router.register("finance/adjustments", views.AdjustmentViewSet, basename="finance-adjustment")
router.register("finance/deduction-categories", views.DeductionCategoryViewSet, basename="finance-deduction-category")
router.register("finance/payments", views.PaymentViewSet, basename="finance-payment")

urlpatterns = [
    path("finance/calculation/", views.CalculationView.as_view(), name="finance-calculation"),
    path("finance/ledger/", views.LedgerView.as_view(), name="finance-ledger"),
    path("finance/farmers/<int:farmer_id>/statement/", views.StatementView.as_view(), name="finance-statement"),
    path(
        "finance/farmers/<int:farmer_id>/statement/download/",
        views.StatementDownloadView.as_view(),
        name="finance-statement-download",
    ),
    path("farmer/me/statement/", views.OwnStatementDownloadView.as_view(), name="farmer-me-statement"),
    path("finance/outstanding/", views.OutstandingView.as_view(), name="finance-outstanding"),
    path("finance/summary/", views.FinanceSummaryView.as_view(), name="finance-summary"),
    path("farmer/me/finance/", views.OwnStatementView.as_view(), name="farmer-me-finance"),
    path("farmer/me/ledger/", views.OwnLedgerView.as_view(), name="farmer-me-ledger"),
    path("farmer/me/payments/<int:payment_id>/receipt/", views.OwnReceiptView.as_view(), name="farmer-me-receipt"),
    *router.urls,
]
