from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("farmers", views.FarmerViewSet, basename="farmer")
router.register("farmer-documents", views.DocumentQueueViewSet, basename="farmer-document")

urlpatterns = [
    path("farmer/me/", views.OwnProfileView.as_view(), name="farmer-me"),
    path("farmer/me/documents/", views.OwnDocumentsView.as_view(), name="farmer-me-documents"),
    path("farmer/me/documents/<int:doc_id>/file/", views.OwnDocumentFileView.as_view(), name="farmer-me-document-file"),
    path("registration/otp/request/", views.RegistrationOTPRequestView.as_view(), name="registration-otp-request"),
    path("registration/otp/verify/", views.RegistrationOTPVerifyView.as_view(), name="registration-otp-verify"),
    path("registration/", views.RegistrationView.as_view(), name="registration-submit"),
    path("registration/status/", views.RegistrationStatusView.as_view(), name="registration-status"),
    *router.urls,
]
