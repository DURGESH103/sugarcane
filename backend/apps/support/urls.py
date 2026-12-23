from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register("complaints", views.ComplaintViewSet, basename="complaint")
router.register("portal/faqs", views.FAQViewSet, basename="portal-faq")

urlpatterns = [
    path("portal/contact/", views.ContactAdminView.as_view(), name="portal-contact"),
    path("farmer/me/dashboard/", views.OwnDashboardView.as_view(), name="farmer-me-dashboard"),
    path("farmer/me/help/", views.OwnHelpView.as_view(), name="farmer-me-help"),
    path("farmer/me/complaints/", views.OwnComplaintsView.as_view(), name="farmer-me-complaints"),
    path("farmer/me/complaints/<int:complaint_id>/", views.OwnComplaintView.as_view(), name="farmer-me-complaint"),
    path(
        "farmer/me/complaints/<int:complaint_id>/reply/",
        views.OwnComplaintReplyView.as_view(),
        name="farmer-me-complaint-reply",
    ),
    path(
        "farmer/me/complaints/<int:complaint_id>/reopen/",
        views.OwnComplaintReopenView.as_view(),
        name="farmer-me-complaint-reopen",
    ),
    path(
        "farmer/me/complaints/<int:complaint_id>/close/",
        views.OwnComplaintCloseView.as_view(),
        name="farmer-me-complaint-close",
    ),
    path(
        "farmer/me/complaints/<int:complaint_id>/attachments/<int:attachment_id>/",
        views.OwnComplaintFileView.as_view(),
        name="farmer-me-complaint-file",
    ),
    *router.urls,
]
