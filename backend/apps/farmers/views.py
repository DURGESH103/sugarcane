"""Farmer APIs: staff management, document review queue, the farmer's own profile, and self-registration."""

from datetime import timedelta

import django_filters
from django.db.models import Count, Q
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsFarmer, IsStaffUser
from apps.accounts.throttles import LoginThrottle, OTPThrottle
from apps.core.exceptions import ServiceError
from apps.core.filters import LocalDateFilter

from . import serializers as s
from .models import (
    ChangeRequestStatus,
    DocumentStatus,
    DocumentType,
    Farmer,
    FarmerDocument,
    FarmerStatus,
    ProfileChangeRequest,
    RegistrationSource,
)
from .services import bank as bank_service
from .services import change_requests, documents, lifecycle, registration, transfer
from .services.duplicates import refresh_possible_duplicates
from .throttles import RegistrationThrottle

TAG = ["Farmers"]
TAG_DOCS = ["Farmer documents"]
TAG_PORTAL = ["Farmer portal"]
TAG_REG = ["Farmer self-registration"]


def _detail_queryset():
    return Farmer.objects.select_related(
        "village__taluka__district__state",
        "bank_account__verified_by",
        "created_by",
        "verified_by",
        "decided_by",
    ).prefetch_related("documents__reviewed_by")


def _file_response(doc: FarmerDocument, download: bool) -> FileResponse:
    response = FileResponse(
        doc.file.open("rb"),
        content_type=doc.content_type,
        as_attachment=download,
        filename=doc.original_name or f"document-{doc.pk}",
    )
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"
    return response


def _download_response(content: bytes, filename: str, content_type: str) -> HttpResponse:
    response = HttpResponse(content, content_type=content_type)
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Cache-Control"] = "private, no-store"
    return response


# --------------------------------------------------------------------------- filters
class FarmerFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status", help_text="One status or a comma-separated list")
    source = django_filters.ChoiceFilter(choices=RegistrationSource.choices)
    village = django_filters.NumberFilter(field_name="village_id")
    taluka = django_filters.NumberFilter(field_name="village__taluka_id")
    district = django_filters.NumberFilter(field_name="village__taluka__district_id")
    registered_from = LocalDateFilter(field_name="registered_at", bound="from")
    registered_to = LocalDateFilter(field_name="registered_at", bound="to")
    bank_verified = django_filters.BooleanFilter(field_name="bank_account__is_verified")
    pending_documents = django_filters.BooleanFilter(method="filter_pending_documents")
    needs_duplicate_review = django_filters.BooleanFilter()

    class Meta:
        model = Farmer
        fields = ["source", "village", "taluka", "district", "needs_duplicate_review"]

    def filter_status(self, queryset, name, value):
        values = [part.strip().upper() for part in value.split(",") if part.strip()]
        valid = [v for v in values if v in FarmerStatus.values]
        return queryset.filter(status__in=valid) if valid else queryset.none()

    def filter_pending_documents(self, queryset, name, value):
        return queryset.filter(pending_documents__gt=0) if value else queryset.filter(pending_documents=0)


# --------------------------------------------------------------------------- staff
_ACTION_PERMISSIONS = {
    "list": Perm.FARMERS_VIEW,
    "retrieve": Perm.FARMERS_VIEW,
    "create": Perm.FARMERS_CREATE,
    "partial_update": Perm.FARMERS_UPDATE,
    "update": Perm.FARMERS_UPDATE,
    "stats": Perm.FARMERS_VIEW,
    "history": Perm.FARMERS_VIEW,
    "duplicates": Perm.FARMERS_VIEW,
    "clear_duplicates": Perm.FARMERS_VERIFY,
    "bank_account": Perm.FARMERS_UPDATE,
    "verify_bank_account": Perm.FARMERS_VERIFY,
    "reveal_bank_account": Perm.FARMERS_VIEW_BANK,
    "documents": Perm.FARMERS_VIEW,
    "review_document": Perm.FARMERS_VERIFY,
    "verify": Perm.FARMERS_VERIFY,
    "approve": Perm.FARMERS_APPROVE,
    "reject": Perm.FARMERS_APPROVE,
    "suspend": Perm.FARMERS_SUSPEND,
    "reactivate": Perm.FARMERS_SUSPEND,
    "export": Perm.FARMERS_EXPORT,
    "import_farmers": Perm.FARMERS_IMPORT,
    "import_template": Perm.FARMERS_IMPORT,
}
_DOCUMENT_FILE_PERMISSIONS = (Perm.FARMERS_VERIFY, Perm.FARMERS_UPDATE, Perm.FARMERS_APPROVE)


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Search and filter farmers"),
    retrieve=extend_schema(tags=TAG, summary="Get a farmer", responses=s.FarmerDetailSerializer),
    create=extend_schema(
        tags=TAG,
        summary="Add a farmer (staff registration)",
        request=s.StaffFarmerCreateSerializer,
        responses={201: s.FarmerDetailSerializer},
    ),
    partial_update=extend_schema(
        tags=TAG,
        summary="Edit farmer details",
        request=s.StaffFarmerUpdateSerializer,
        responses=s.FarmerDetailSerializer,
    ),
)
class FarmerViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Farmers are never deleted: rejected and suspended records stay for history."""

    filterset_class = FarmerFilter
    search_fields = ["full_name", "farmer_code", "application_ref", "mobile", "relative_name"]
    ordering_fields = ["registered_at", "full_name", "farmer_code", "status"]
    ordering = ["-registered_at"]
    http_method_names = ["get", "post", "patch", "put", "head", "options"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_permissions(self):
        code = _ACTION_PERMISSIONS.get(self.action, Perm.FARMERS_VIEW)
        if self.action == "documents" and self.request.method == "POST":
            code = Perm.FARMERS_UPDATE
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_queryset(self):
        if self.action == "list" or self.action == "export":
            return Farmer.objects.select_related("village__taluka__district__state", "bank_account").annotate(
                pending_documents=Count("documents", filter=Q(documents__status=DocumentStatus.PENDING))
            )
        return _detail_queryset()

    def get_serializer_class(self):
        if self.action == "list":
            return s.FarmerListSerializer
        if self.action == "create":
            return s.StaffFarmerCreateSerializer
        if self.action in ("update", "partial_update"):
            return s.StaffFarmerUpdateSerializer
        return s.FarmerDetailSerializer

    def _detail(self, farmer: Farmer, status_code=status.HTTP_200_OK) -> Response:
        return Response(s.FarmerDetailSerializer(_detail_queryset().get(pk=farmer.pk)).data, status=status_code)

    def create(self, request, *args, **kwargs):
        data = s.StaffFarmerCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        approve_now = validated.pop("approve_now", False)
        personal, bank = s.split_bank(validated)
        farmer = lifecycle.create_farmer(
            request.user, personal, bank, source=RegistrationSource.STAFF, approve_now=approve_now
        )
        return self._detail(farmer, status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        farmer = self.get_object()
        data = s.StaffFarmerUpdateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(lifecycle.update_farmer(request.user, farmer, dict(data.validated_data)))

    # ----- overview
    @extend_schema(
        tags=TAG,
        summary="Counts for the farmer dashboard",
        responses=inline_serializer(
            "FarmerStats",
            {
                "by_status": serializers.DictField(child=serializers.IntegerField()),
                "total": serializers.IntegerField(),
                "pending_documents": serializers.IntegerField(),
                "needs_duplicate_review": serializers.IntegerField(),
                "registered_last_30_days": serializers.IntegerField(),
                "self_registered_last_30_days": serializers.IntegerField(),
            },
        ),
    )
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def stats(self, request):
        by_status = dict(Farmer.objects.values_list("status").annotate(n=Count("id")).values_list("status", "n"))
        since = timezone.now() - timedelta(days=30)
        recent = Farmer.objects.filter(registered_at__gte=since)
        return Response(
            {
                "by_status": {code: by_status.get(code, 0) for code in FarmerStatus.values},
                "total": sum(by_status.values()),
                "pending_documents": FarmerDocument.objects.filter(status=DocumentStatus.PENDING)
                .exclude(farmer__status=FarmerStatus.REJECTED)
                .count(),
                "needs_duplicate_review": Farmer.objects.filter(
                    needs_duplicate_review=True, status__in=[FarmerStatus.PENDING, FarmerStatus.VERIFIED]
                ).count(),
                "registered_last_30_days": recent.count(),
                "self_registered_last_30_days": recent.filter(source=RegistrationSource.SELF).count(),
            }
        )

    # ----- history and duplicates
    @extend_schema(tags=TAG, summary="Registration and status history", responses=s.StatusHistorySerializer(many=True))
    @action(detail=True, methods=["get"], pagination_class=None, filterset_class=None)
    def history(self, request, pk=None):
        farmer = self.get_object()
        return Response(s.StatusHistorySerializer(farmer.status_history.all(), many=True).data)

    @extend_schema(
        tags=TAG,
        summary="Possible duplicate farmers",
        responses=inline_serializer(
            "FarmerDuplicates",
            {
                "matches": s.DuplicateMatchSerializer(many=True),
                "reviewed_ids": serializers.ListField(child=serializers.IntegerField()),
                "needs_review": serializers.BooleanField(),
                "remark": serializers.CharField(),
            },
        ),
    )
    @action(detail=True, methods=["get"], pagination_class=None, filterset_class=None)
    def duplicates(self, request, pk=None):
        farmer = self.get_object()
        ids = refresh_possible_duplicates(farmer)
        if farmer.needs_duplicate_review != farmer.has_unreviewed_duplicates:
            farmer.save(update_fields=["possible_duplicate_ids", "updated_at"])
        matches = Farmer.objects.select_related("village__taluka").filter(pk__in=ids)
        return Response(
            {
                "matches": s.DuplicateMatchSerializer(matches, many=True).data,
                "reviewed_ids": farmer.duplicates_cleared_ids,
                "needs_review": farmer.has_unreviewed_duplicates,
                "remark": farmer.duplicates_remark,
            }
        )

    @extend_schema(
        tags=TAG, summary="Mark possible duplicates as different people", request=s.DuplicateReviewSerializer
    )
    @action(detail=True, methods=["post"], url_path="duplicates/clear")
    def clear_duplicates(self, request, pk=None):
        data = s.DuplicateReviewSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(lifecycle.clear_duplicates(request.user, self.get_object(), data.validated_data["remark"]))

    # ----- bank details
    @extend_schema(
        tags=TAG,
        summary="Replace bank details (they must be verified again)",
        request=s.BankInputSerializer,
        responses=s.FarmerDetailSerializer,
    )
    @action(detail=True, methods=["put"], url_path="bank-account")
    def bank_account(self, request, pk=None):
        data = s.BankInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(lifecycle.update_bank_account(request.user, self.get_object(), dict(data.validated_data)))

    @extend_schema(tags=TAG, summary="Mark bank details verified", request=None, responses=s.FarmerDetailSerializer)
    @action(detail=True, methods=["post"], url_path="bank-account/verify")
    def verify_bank_account(self, request, pk=None):
        return self._detail(lifecycle.verify_bank_account(request.user, self.get_object()))

    @extend_schema(
        tags=TAG,
        summary="Show the full bank account number (logged)",
        request=None,
        responses=inline_serializer("RevealedAccount", {"account_number": serializers.CharField()}),
    )
    @action(detail=True, methods=["post"], url_path="bank-account/reveal")
    def reveal_bank_account(self, request, pk=None):
        farmer = self.get_object()
        if not hasattr(farmer, "bank_account"):
            raise ServiceError("This farmer has no bank details.", code="no_bank_account", status_code=404)
        return Response({"account_number": bank_service.reveal_account_number(farmer, request.user)})

    # ----- documents
    @extend_schema(
        tags=TAG_DOCS,
        summary="List or upload a farmer's documents",
        request={"multipart/form-data": s.DocumentUploadSerializer},
        responses=s.DocumentSerializer(many=True),
        methods=["GET", "POST"],
    )
    @action(detail=True, methods=["get", "post"], pagination_class=None, filterset_class=None)
    def documents(self, request, pk=None):
        farmer = self.get_object()
        if request.method == "POST":
            if farmer.status == FarmerStatus.REJECTED:
                raise ServiceError(
                    "Documents cannot be added to a rejected registration.", code="invalid_status", status_code=409
                )
            data = s.DocumentUploadSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            doc = documents.store(
                farmer, data.validated_data["doc_type"], data.validated_data["file"], actor=request.user
            )
            return Response(s.DocumentSerializer(doc).data, status=status.HTTP_201_CREATED)
        return Response(s.DocumentSerializer(farmer.documents.select_related("reviewed_by"), many=True).data)

    @extend_schema(
        tags=TAG_DOCS,
        summary="Verify or reject a document",
        request=s.DocumentReviewSerializer,
        responses=s.DocumentSerializer,
    )
    @action(detail=True, methods=["post"], url_path=r"documents/(?P<doc_id>\d+)/review")
    def review_document(self, request, pk=None, doc_id=None):
        farmer = self.get_object()
        doc = get_object_or_404(FarmerDocument, pk=doc_id, farmer=farmer)
        data = s.DocumentReviewSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        doc = documents.review(doc, request.user, **data.validated_data)
        return Response(s.DocumentSerializer(doc).data)

    @extend_schema(
        tags=TAG_DOCS,
        summary="Open a document file",
        parameters=[OpenApiParameter("download", bool, description="Send as an attachment")],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=True, methods=["get"], url_path=r"documents/(?P<doc_id>\d+)/file")
    def document_file(self, request, pk=None, doc_id=None):
        if not any(request.user.has_app_permission(code) for code in _DOCUMENT_FILE_PERMISSIONS):
            raise ServiceError(
                "You do not have permission to open farmer documents.", code="permission_denied", status_code=403
            )
        farmer = self.get_object()
        doc = get_object_or_404(FarmerDocument, pk=doc_id, farmer=farmer)
        documents.log_view(doc, request.user)
        return _file_response(doc, request.query_params.get("download") == "true")

    # ----- decisions
    def _decision(self, request, fn, serializer_class, field):
        data = serializer_class(data=request.data)
        data.is_valid(raise_exception=True)
        return self._detail(fn(request.user, self.get_object(), data.validated_data[field]))

    @extend_schema(
        tags=TAG,
        summary="Mark a registration verified",
        request=s.RemarksSerializer,
        responses=s.FarmerDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        return self._decision(request, lifecycle.verify, s.RemarksSerializer, "remarks")

    @extend_schema(
        tags=TAG,
        summary="Approve a verified registration",
        request=s.RemarksSerializer,
        responses=s.FarmerDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._decision(request, lifecycle.approve, s.RemarksSerializer, "remarks")

    @extend_schema(
        tags=TAG, summary="Reject a registration", request=s.ReasonSerializer, responses=s.FarmerDetailSerializer
    )
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decision(request, lifecycle.reject, s.ReasonSerializer, "reason")

    @extend_schema(
        tags=TAG, summary="Suspend an approved farmer", request=s.ReasonSerializer, responses=s.FarmerDetailSerializer
    )
    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        return self._decision(request, lifecycle.suspend, s.ReasonSerializer, "reason")

    @extend_schema(
        tags=TAG,
        summary="Reactivate a suspended farmer",
        request=s.RemarksSerializer,
        responses=s.FarmerDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def reactivate(self, request, pk=None):
        return self._decision(request, lifecycle.reactivate, s.RemarksSerializer, "remarks")

    # ----- import / export
    @extend_schema(
        tags=TAG,
        summary="Export the filtered farmer list",
        parameters=[OpenApiParameter("file_format", str, enum=["csv", "xlsx"])],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def export(self, request):
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        queryset = self.filter_queryset(self.get_queryset())
        filters = {k: v for k, v in request.query_params.items() if k not in ("file_format", "page", "page_size")}
        return _download_response(*transfer.export(request.user, queryset, fmt, filters))

    @extend_schema(
        tags=TAG,
        summary="Download the import template",
        parameters=[OpenApiParameter("file_format", str, enum=["csv", "xlsx"])],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["get"], url_path="import/template", pagination_class=None, filterset_class=None)
    def import_template(self, request):
        fmt = "xlsx" if request.query_params.get("file_format") == "xlsx" else "csv"
        return _download_response(*transfer.template(fmt))

    @extend_schema(
        tags=TAG,
        summary="Check or import a CSV/Excel file of farmers",
        description="Send `commit=false` to check the file and see every problem; `commit=true` imports it "
        "(only when every row is valid).",
        request={
            "multipart/form-data": inline_serializer(
                "FarmerImportRequest", {"file": serializers.FileField(), "commit": serializers.BooleanField()}
            )
        },
        responses=OpenApiResponse(description="Import report"),
    )
    @action(detail=False, methods=["post"], url_path="import", pagination_class=None, filterset_class=None)
    def import_farmers(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": ["Choose a CSV or Excel file."]})
        commit = str(request.data.get("commit", "false")).lower() == "true"
        report = transfer.run_import(request.user, upload, commit=commit)
        return Response(report, status=status.HTTP_201_CREATED if report["committed"] else status.HTTP_200_OK)


@extend_schema_view(
    list=extend_schema(
        tags=TAG_DOCS,
        summary="Documents waiting for review (all farmers)",
        parameters=[
            OpenApiParameter("status", str, enum=DocumentStatus.values),
            OpenApiParameter("doc_type", str, enum=DocumentType.values),
        ],
    )
)
class DocumentQueueViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = s.DocumentQueueSerializer
    ordering = ["created_at"]
    ordering_fields = ["created_at"]

    def get_permissions(self):
        return [IsStaffUser(), HasPermission.require(Perm.FARMERS_VERIFY)()]

    def get_queryset(self):
        params = self.request.query_params
        qs = FarmerDocument.objects.select_related("farmer__village", "reviewed_by").exclude(
            farmer__status=FarmerStatus.REJECTED
        )
        doc_status = params.get("status", DocumentStatus.PENDING)
        if doc_status in DocumentStatus.values:
            qs = qs.filter(status=doc_status)
        if params.get("doc_type") in DocumentType.values:
            qs = qs.filter(doc_type=params["doc_type"])
        return qs


# --------------------------------------------------------------------------- farmer portal
def _own_farmer(request) -> Farmer:
    farmer = _detail_queryset().filter(user=request.user).first()
    if farmer is None:
        raise ServiceError("No farmer record is linked to this account.", code="not_found", status_code=404)
    return farmer


class OwnProfileView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="My farmer profile", responses=s.OwnFarmerProfileSerializer)
    def get(self, request):
        return Response(s.OwnFarmerProfileSerializer(_own_farmer(request)).data)

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Update my contact details",
        request=s.OwnProfileUpdateSerializer,
        responses=s.OwnFarmerProfileSerializer,
    )
    def patch(self, request):
        _own_farmer(request)
        data = s.OwnProfileUpdateSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        lifecycle.update_own_profile(request.user, dict(data.validated_data))
        return Response(s.OwnFarmerProfileSerializer(_own_farmer(request)).data)


class OwnDocumentsView(APIView):
    permission_classes = [IsFarmer]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(tags=TAG_PORTAL, summary="My documents", responses=s.OwnDocumentSerializer(many=True))
    def get(self, request):
        return Response(s.OwnDocumentSerializer(_own_farmer(request).documents.all(), many=True).data)

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Upload a document",
        request={"multipart/form-data": s.DocumentUploadSerializer},
        responses={201: s.OwnDocumentSerializer},
    )
    def post(self, request):
        farmer = _own_farmer(request)
        data = s.DocumentUploadSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        doc = documents.store(farmer, data.validated_data["doc_type"], data.validated_data["file"], actor=request.user)
        return Response(s.OwnDocumentSerializer(doc).data, status=status.HTTP_201_CREATED)


class OwnDocumentFileView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Open one of my documents",
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request, doc_id: int):
        # Scoped to the signed-in farmer: another farmer's document id simply does not exist here.
        doc = get_object_or_404(FarmerDocument, pk=doc_id, farmer__user=request.user)
        return _file_response(doc, request.query_params.get("download") == "true")


def _split_change(validated: dict) -> tuple[dict, dict | None, str]:
    reason = validated.pop("reason")
    bank_keys = ("account_holder_name", "account_number", "ifsc", "bank_name", "branch_name")
    bank = {k: validated.pop(k) for k in bank_keys if k in validated}
    return validated, (bank if bank.get("account_number") else None), reason


class OwnChangeRequestsView(APIView):
    permission_classes = [IsFarmer]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(
        tags=TAG_PORTAL, summary="My profile change requests", responses=s.OwnChangeRequestSerializer(many=True)
    )
    def get(self, request):
        farmer = _own_farmer(request)
        return Response(s.OwnChangeRequestSerializer(farmer.change_requests.select_related("document"), many=True).data)

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Ask for verified details to be changed (optional supporting document as 'document')",
        request={"multipart/form-data": s.ChangeRequestInputSerializer},
        responses={201: s.OwnChangeRequestSerializer},
    )
    def post(self, request):
        farmer = _own_farmer(request)
        data = s.ChangeRequestInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        personal, bank, reason = _split_change(dict(data.validated_data))
        created = change_requests.create(request.user, farmer, personal, bank, reason, request.FILES.get("document"))
        return Response(s.OwnChangeRequestSerializer(created).data, status=status.HTTP_201_CREATED)


class OwnChangeRequestCancelView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Withdraw my pending change request",
        request=None,
        responses=s.OwnChangeRequestSerializer,
    )
    def post(self, request, request_id: int):
        item = get_object_or_404(ProfileChangeRequest, pk=request_id, farmer__user=request.user)
        return Response(s.OwnChangeRequestSerializer(change_requests.cancel(request.user, item)).data)


@extend_schema_view(
    list=extend_schema(
        tags=TAG,
        summary="Profile change requests from farmers",
        parameters=[OpenApiParameter("status", str, enum=ChangeRequestStatus.values)],
    )
)
class ChangeRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = s.ChangeRequestSerializer
    search_fields = ["number", "farmer__full_name", "farmer__farmer_code", "farmer__mobile"]
    ordering = ["-created_at"]

    def get_permissions(self):
        code = Perm.FARMERS_UPDATE if self.action in ("approve", "reject") else Perm.FARMERS_VIEW
        return [IsStaffUser(), HasPermission.require(code)()]

    def get_queryset(self):
        qs = ProfileChangeRequest.objects.select_related("farmer", "decided_by", "document")
        value = self.request.query_params.get("status")
        if self.action == "list" and value in ChangeRequestStatus.values:
            qs = qs.filter(status=value)
        farmer = self.request.query_params.get("farmer")
        if self.action == "list" and farmer and farmer.isdigit():
            qs = qs.filter(farmer_id=int(farmer))
        return qs

    @extend_schema(
        tags=TAG,
        summary="Approve and apply a change request",
        request=s.RemarksSerializer,
        responses=s.ChangeRequestSerializer,
    )
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        data = s.RemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        item = change_requests.approve(request.user, self.get_object(), data.validated_data["remarks"])
        return Response(s.ChangeRequestSerializer(self.get_queryset().get(pk=item.pk)).data)

    @extend_schema(
        tags=TAG, summary="Reject a change request", request=s.ReasonSerializer, responses=s.ChangeRequestSerializer
    )
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        data = s.ReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        item = change_requests.reject(request.user, self.get_object(), data.validated_data["reason"])
        return Response(s.ChangeRequestSerializer(self.get_queryset().get(pk=item.pk)).data)


# --------------------------------------------------------------------------- self-registration
class _PublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]


class RegistrationOTPRequestView(_PublicView):
    throttle_classes = [OTPThrottle]

    @extend_schema(
        tags=TAG_REG,
        summary="Send a code to verify the mobile number",
        responses=s.CodeSentSerializer,
        request=s.RegistrationOTPRequestSerializer,
    )
    def post(self, request):
        data = s.RegistrationOTPRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(registration.request_code(data.validated_data["mobile"]))


class RegistrationOTPVerifyView(_PublicView):
    throttle_classes = [LoginThrottle]

    @extend_schema(
        tags=TAG_REG,
        summary="Verify the code; returns a registration token and any existing application",
        responses=s.RegistrationVerifiedSerializer,
        request=s.RegistrationOTPVerifySerializer,
    )
    def post(self, request):
        data = s.RegistrationOTPVerifySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(registration.verify_code(**data.validated_data))


def _registration_token(request) -> str:
    return request.headers.get("X-Registration-Token", "")


class RegistrationView(_PublicView):
    throttle_classes = [RegistrationThrottle]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(
        tags=TAG_REG,
        summary="Submit a registration",
        description="Requires the `X-Registration-Token` header. Files: `doc_ID_PROOF` and `doc_BANK_PROOF` "
        "(required), `doc_PHOTO` and `doc_OTHER` (optional).",
        request={"multipart/form-data": s.RegistrationSubmitSerializer},
        responses={201: s.ApplicationSummarySerializer},
    )
    def post(self, request):
        token = _registration_token(request)
        registration.mobile_from_token(token)  # fail fast before validating the form
        data = s.RegistrationSubmitSerializer(data=request.data)
        errors = {} if data.is_valid() else dict(data.errors)
        uploads = {}
        for doc_type in DocumentType.values:
            uploaded = request.FILES.get(f"doc_{doc_type}")
            if uploaded is not None:
                uploads[doc_type] = uploaded
        for required in (DocumentType.ID_PROOF, DocumentType.BANK_PROOF):
            if required not in uploads:
                errors[f"doc_{required}"] = [f"Upload your {DocumentType(required).label.lower()}."]
        if errors:
            raise ValidationError(errors)
        personal, bank = s.split_bank(dict(data.validated_data))
        farmer = registration.submit(token, personal, bank, uploads)
        return Response(registration.application_summary(farmer), status=status.HTTP_201_CREATED)


class RegistrationStatusView(_PublicView):
    throttle_classes = [OTPThrottle]

    @extend_schema(
        tags=TAG_REG,
        summary="Status of my application (needs X-Registration-Token)",
        responses=s.ApplicationSummarySerializer,
    )
    def get(self, request):
        summary = registration.status_for_token(_registration_token(request))
        if summary is None:
            raise ServiceError("No registration was found for this mobile number.", code="not_found", status_code=404)
        return Response(summary)
