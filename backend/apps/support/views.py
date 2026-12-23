"""Complaints (farmer and staff sides), help content, and the farmer's dashboard summary."""

from django.db.models import Count, Q, Sum
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.models import User
from apps.accounts.permissions import HasPermission, IsFarmer, IsStaffUser
from apps.core.exceptions import ServiceError
from apps.core.pagination import StandardPagination
from apps.farmers.models import Farmer

from . import serializers as s
from . import services
from .models import (
    FAQ,
    OPEN_STATUSES,
    Complaint,
    ComplaintAttachment,
    ComplaintCategory,
    ComplaintStatus,
    PortalContact,
)

TAG = ["Complaints"]
TAG_PORTAL = ["Farmer portal"]
TAG_HELP = ["Portal help"]


def _own_farmer(request) -> Farmer:
    farmer = Farmer.objects.select_related("village").filter(user=request.user).first()
    if farmer is None:
        raise ServiceError("No farmer record is linked to this account.", code="not_found", status_code=404)
    return farmer


def _file(attachment: ComplaintAttachment) -> FileResponse:
    response = FileResponse(
        attachment.file.open("rb"), content_type=attachment.content_type, filename=attachment.original_name
    )
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
    return response


def _uploads(request) -> list:
    return request.FILES.getlist("files")


# --------------------------------------------------------------------------- farmer side
class OwnComplaintsView(APIView, StandardPagination):
    permission_classes = [IsFarmer]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(tags=TAG_PORTAL, summary="My complaints", responses=s.ComplaintListSerializer(many=True))
    def get(self, request):
        qs = Complaint.objects.filter(farmer=_own_farmer(request)).select_related(
            "farmer__village", "delivery", "payment"
        )
        page = self.paginate_queryset(qs, request, view=self)
        return self.get_paginated_response(s.ComplaintListSerializer(page, many=True).data)

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Raise a complaint (up to 3 photos or PDFs as 'files')",
        request={"multipart/form-data": s.ComplaintCreateSerializer},
        responses={201: s.OwnComplaintSerializer},
    )
    def post(self, request):
        farmer = _own_farmer(request)
        data = s.ComplaintCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        complaint = services.create(request.user, farmer, dict(data.validated_data), _uploads(request))
        return Response(
            s.OwnComplaintSerializer(complaint, context={"farmer_view": True}).data, status=status.HTTP_201_CREATED
        )


def _own_complaint(request, complaint_id: int) -> Complaint:
    # Scoped to the signed-in farmer: another farmer's complaint id simply does not exist here.
    return get_object_or_404(
        Complaint.objects.select_related("farmer__village", "delivery", "payment"),
        pk=complaint_id,
        farmer__user=request.user,
    )


class OwnComplaintView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="One of my complaints with its replies", responses=s.OwnComplaintSerializer)
    def get(self, request, complaint_id: int):
        complaint = _own_complaint(request, complaint_id)
        if complaint.unread_by_farmer:
            Complaint.objects.filter(pk=complaint.pk).update(unread_by_farmer=False)
        return Response(s.OwnComplaintSerializer(complaint, context={"farmer_view": True}).data)


class OwnComplaintReplyView(APIView):
    permission_classes = [IsFarmer]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Reply to my complaint",
        request={"multipart/form-data": s.ReplySerializer},
        responses=s.OwnComplaintSerializer,
    )
    def post(self, request, complaint_id: int):
        complaint = _own_complaint(request, complaint_id)
        data = s.ReplySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        complaint = services.farmer_reply(request.user, complaint, data.validated_data["body"], _uploads(request))
        return Response(
            s.OwnComplaintSerializer(_own_complaint(request, complaint.pk), context={"farmer_view": True}).data
        )


class OwnComplaintReopenView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Reopen my resolved complaint",
        request=s.ReopenSerializer,
        responses=s.OwnComplaintSerializer,
    )
    def post(self, request, complaint_id: int):
        data = s.ReopenSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        complaint = services.farmer_reopen(
            request.user, _own_complaint(request, complaint_id), data.validated_data["reason"]
        )
        return Response(
            s.OwnComplaintSerializer(_own_complaint(request, complaint.pk), context={"farmer_view": True}).data
        )


class OwnComplaintCloseView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL, summary="Close my complaint (problem solved)", request=None, responses=s.OwnComplaintSerializer
    )
    def post(self, request, complaint_id: int):
        complaint = services.farmer_close(request.user, _own_complaint(request, complaint_id))
        return Response(
            s.OwnComplaintSerializer(_own_complaint(request, complaint.pk), context={"farmer_view": True}).data
        )


class OwnComplaintFileView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Open an attachment of my complaint",
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request, complaint_id: int, attachment_id: int):
        complaint = _own_complaint(request, complaint_id)
        attachment = get_object_or_404(
            ComplaintAttachment.objects.exclude(message__internal=True), pk=attachment_id, complaint=complaint
        )
        return _file(attachment)


class OwnHelpView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="Factory contact details and help questions", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(
            {
                "contact": s.ContactSerializer(PortalContact.load()).data,
                "faqs": s.FAQSerializer(FAQ.objects.filter(is_active=True), many=True).data,
                "categories": [{"value": v, "label": label} for v, label in ComplaintCategory.choices],
                "reopen_days": services.reopen_window().days,
            }
        )


# --------------------------------------------------------------------------- staff side
@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="Complaints from farmers",
        parameters=[
            OpenApiParameter("status", str),
            OpenApiParameter("category", str),
            OpenApiParameter("assigned", str, description="me, none"),
            OpenApiParameter("unread", str, description="1: only those with a farmer message not yet read"),
        ],
    ),
    retrieve=extend_schema(tags=TAG, summary="A complaint with replies and internal notes"),
)
class ComplaintViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    search_fields = ["number", "subject", "farmer__full_name", "farmer__farmer_code", "farmer__mobile"]
    ordering = ["-last_activity_at"]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        code = Perm.COMPLAINTS_MANAGE if self.action == "update_complaint" else Perm.COMPLAINTS_VIEW
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_queryset(self):
        qs = Complaint.objects.select_related("farmer__village", "assigned_to", "delivery", "payment")
        if self.action != "list":
            return qs
        params = self.request.query_params
        status_value = params.get("status", "")
        if status_value == "OPEN_ALL":
            qs = qs.filter(status__in=OPEN_STATUSES)
        elif status_value in ComplaintStatus.values:
            qs = qs.filter(status=status_value)
        if params.get("category") in ComplaintCategory.values:
            qs = qs.filter(category=params["category"])
        if params.get("assigned") == "me":
            qs = qs.filter(assigned_to=self.request.user)
        elif params.get("assigned") == "none":
            qs = qs.filter(assigned_to__isnull=True)
        if params.get("unread") == "1":
            qs = qs.filter(unread_by_staff=True)
        farmer = params.get("farmer")
        if farmer and farmer.isdigit():
            qs = qs.filter(farmer_id=int(farmer))
        return qs

    def get_serializer_class(self):
        return s.ComplaintListSerializer if self.action == "list" else s.ComplaintDetailSerializer

    def retrieve(self, request, *args, **kwargs):
        complaint = self.get_object()
        if complaint.unread_by_staff:
            Complaint.objects.filter(pk=complaint.pk).update(unread_by_staff=False)
        return Response(s.ComplaintDetailSerializer(complaint).data)

    @extend_schema(
        tags=TAG,
        summary="Reply, add an internal note, change status or assign",
        request={"multipart/form-data": s.StaffUpdateSerializer},
        responses=s.ComplaintDetailSerializer,
    )
    @action(detail=True, methods=["post"], url_path="update")
    def update_complaint(self, request, pk=None):
        data = s.StaffUpdateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        assignee = None
        if v["assign_to"]:
            assignee = User.objects.filter(pk=v["assign_to"], is_active=True).exclude(role__portal="FARMER").first()
            if assignee is None or not assignee.has_app_permission(Perm.COMPLAINTS_MANAGE):
                raise ServiceError(
                    "Assign it to an active staff member who can handle complaints.",
                    code="validation_error",
                    fields={"assign_to": ["Not allowed."]},
                )
        complaint = services.staff_update(
            request.user,
            self.get_object(),
            body=v["body"],
            internal=v["internal"],
            status=v["status"],
            assign_to=assignee,
            uploads=_uploads(request),
        )
        return Response(s.ComplaintDetailSerializer(self.get_queryset().get(pk=complaint.pk)).data)

    @extend_schema(
        tags=TAG, summary="Open an attachment", responses={(200, "application/octet-stream"): OpenApiTypes.BINARY}
    )
    @action(detail=True, methods=["get"], url_path=r"attachments/(?P<attachment_id>\d+)")
    def attachment(self, request, pk=None, attachment_id=None):
        return _file(get_object_or_404(ComplaintAttachment, pk=attachment_id, complaint=self.get_object()))

    @extend_schema(tags=TAG, summary="Counts for the support inbox", responses=OpenApiTypes.OBJECT)
    @action(detail=False, methods=["get"], pagination_class=None)
    def summary(self, request):
        base = Complaint.objects.all()
        return Response(
            {
                "open": base.filter(status=ComplaintStatus.OPEN).count(),
                "in_progress": base.filter(status=ComplaintStatus.IN_PROGRESS).count(),
                "unread": base.filter(unread_by_staff=True, status__in=OPEN_STATUSES).count(),
                "unassigned": base.filter(assigned_to__isnull=True, status__in=OPEN_STATUSES).count(),
                "mine": base.filter(assigned_to=request.user, status__in=OPEN_STATUSES).count(),
                "handlers": [
                    {"id": u.pk, "name": u.full_name}
                    for u in User.objects.filter(is_active=True)
                    .exclude(role__portal="FARMER")
                    .select_related("role")
                    .order_by("full_name")
                    if u.has_app_permission(Perm.COMPLAINTS_MANAGE)
                ],
            }
        )


class ContactAdminView(APIView):
    def get_permissions(self):
        return [
            IsStaffUser(),
            HasPermission.require(Perm.PORTAL_MANAGE if self.request.method == "PUT" else Perm.COMPLAINTS_VIEW)(),
        ]

    @extend_schema(tags=TAG_HELP, summary="Factory contact details shown to farmers", responses=s.ContactSerializer)
    def get(self, request):
        return Response(s.ContactSerializer(PortalContact.load()).data)

    @extend_schema(
        tags=TAG_HELP,
        summary="Change the factory contact details",
        request=s.ContactSerializer,
        responses=s.ContactSerializer,
    )
    def put(self, request):
        data = s.ContactSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(s.ContactSerializer(services.save_contact(request.user, dict(data.validated_data))).data)


@extend_schema_view(
    list=extend_schema(tags=TAG_HELP, summary="Help questions"),
    create=extend_schema(tags=TAG_HELP, summary="Add a help question"),
    partial_update=extend_schema(tags=TAG_HELP, summary="Change a help question"),
)
class FAQViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    serializer_class = s.FAQSerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return [
            IsStaffUser(),
            HasPermission.require(Perm.PORTAL_MANAGE if self.request.method != "GET" else Perm.COMPLAINTS_VIEW)(),
        ]

    def get_queryset(self):
        return FAQ.objects.all()

    def create(self, request, *args, **kwargs):
        data = s.FAQSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(s.FAQSerializer(services.save_faq(request.user, dict(data.validated_data))).data, status=201)

    def update(self, request, *args, **kwargs):
        data = s.FAQSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return Response(
            s.FAQSerializer(services.save_faq(request.user, dict(data.validated_data), self.get_object())).data
        )


# --------------------------------------------------------------------------- farmer dashboard
class OwnDashboardView(APIView):
    """One call for the farmer's home screen. Every figure comes from the farmer's own records."""

    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="My dashboard",
        parameters=[OpenApiParameter("season", int)],
        responses=OpenApiTypes.OBJECT,
    )
    def get(self, request):
        from apps.finance.services.statements import farmer_statement
        from apps.notifications.models import Notification
        from apps.procurement.models import CaneDelivery, DeliveryStatus
        from apps.procurement.serializers import OwnDeliverySerializer

        farmer = _own_farmer(request)
        season = request.query_params.get("season")
        season_id = int(season) if season and season.isdigit() else None
        deliveries = CaneDelivery.objects.filter(farmer=farmer).exclude(status=DeliveryStatus.CANCELLED)
        if season_id:
            deliveries = deliveries.filter(season_id=season_id)
        supply = deliveries.aggregate(
            total=Count("id"),
            accepted=Count("id", filter=Q(status=DeliveryStatus.ACCEPTED)),
            accepted_kg=Sum("accepted_weight_kg"),
        )
        money = farmer_statement(farmer, season_id)
        recent = deliveries.select_related("season", "variety", "vehicle", "crop").order_by("-delivery_date", "-id")[:3]
        notifications = Notification.objects.filter(user=request.user).order_by("-created_at")
        total_payable = str(sum(map(_dec, (money["cane_amount"], money["adjustments"]))))
        return Response(
            {
                "farmer": {
                    "farmer_code": farmer.farmer_code,
                    "application_ref": farmer.application_ref,
                    "full_name": farmer.full_name,
                    "status": farmer.status,
                    "status_label": farmer.get_status_display(),
                    "village_name": farmer.village.name,
                },
                "supply": {
                    "deliveries": supply["total"],
                    "accepted_deliveries": supply["accepted"],
                    "accepted_kg": f"{_dec(supply['accepted_kg'] or 0):.3f}",
                },
                "money": {
                    "total_payable": f"{_dec(total_payable):.2f}",
                    "received": money["payments"],
                    "advances": money["advances"],
                    "deductions": money["deductions"],
                    "balance": money["balance"],
                    "not_yet_priced": money["not_yet_priced"],
                },
                "recent_deliveries": OwnDeliverySerializer(recent, many=True).data,
                "notifications": {
                    "unread": notifications.filter(read_at__isnull=True).count(),
                    "latest": [
                        {
                            "id": n.pk,
                            "title": n.title,
                            "body": n.body,
                            "link": n.link,
                            "read": n.read_at is not None,
                            "created_at": n.created_at,
                        }
                        for n in notifications[:3]
                    ],
                },
                "open_complaints": Complaint.objects.filter(farmer=farmer, status__in=OPEN_STATUSES).count(),
                "unread_complaints": Complaint.objects.filter(farmer=farmer, unread_by_farmer=True).count(),
                "pending_change_request": farmer.change_requests.filter(status="PENDING").exists(),
            }
        )


def _dec(value):
    from decimal import Decimal

    return Decimal(str(value))
