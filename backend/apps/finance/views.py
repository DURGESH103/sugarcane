"""Finance APIs: rates, payment calculation, advances/deductions/adjustments, payments, ledger,
outstanding balances, reconciliation, and the farmer's own account."""

import django_filters
from django.conf import settings
from django.db.models import Q, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsFarmer, IsStaffUser
from apps.core.exceptions import ServiceError
from apps.core.filters import LocalDateFilter
from apps.core.pagination import StandardPagination
from apps.farmers.models import Farmer

from . import serializers as s
from .models import (
    Adjustment,
    Advance,
    CaneRate,
    Deduction,
    DeductionCategory,
    EntryStatus,
    LedgerEntry,
    Payment,
    PaymentMethod,
    PaymentStatus,
    RateStatus,
)
from .services import credits, entries, payments, rates, statements
from .services.common import ZERO, money

TAG = ["Finance"]
TAG_PORTAL = ["Farmer portal"]


def _perm(code):
    return [IsStaffUser(), HasPermission.require(code)()]


def _int(request, name):
    value = request.query_params.get(name)
    return int(value) if value and value.isdigit() else None


# --------------------------------------------------------------------------- rates
class RateFilter(django_filters.FilterSet):
    season = django_filters.NumberFilter(field_name="season_id")
    variety = django_filters.NumberFilter(field_name="variety_id")
    status = django_filters.ChoiceFilter(choices=RateStatus.choices)

    class Meta:
        model = CaneRate
        fields = ["season", "variety", "status"]


_RATE_PERMS = {
    "create": Perm.FINANCE_RATES_MANAGE,
    "partial_update": Perm.FINANCE_RATES_MANAGE,
    "update": Perm.FINANCE_RATES_MANAGE,
    "submit": Perm.FINANCE_RATES_MANAGE,
    "approve": Perm.FINANCE_RATES_APPROVE,
    "reject": Perm.FINANCE_RATES_APPROVE,
    "withdraw": Perm.FINANCE_RATES_APPROVE,
}


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Cane rates and their history"),
    create=extend_schema(
        tags=TAG, summary="Draft a cane rate", request=s.CaneRateWriteSerializer, responses={201: s.CaneRateSerializer}
    ),
    partial_update=extend_schema(
        tags=TAG, summary="Change a draft rate", request=s.CaneRateWriteSerializer, responses=s.CaneRateSerializer
    ),
)
class CaneRateViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = s.CaneRateSerializer
    filterset_class = RateFilter
    ordering = ["-effective_from", "-id"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return _perm(_RATE_PERMS.get(self.action, Perm.FINANCE_VIEW))

    def get_queryset(self):
        return CaneRate.objects.select_related("season", "variety", "created_by", "submitted_by", "decided_by")

    def _out(self, rate, code=status.HTTP_200_OK):
        return Response(s.CaneRateSerializer(self.get_queryset().get(pk=rate.pk)).data, status=code)

    def create(self, request, *args, **kwargs):
        data = s.CaneRateWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(rates.save_draft(request.user, dict(data.validated_data)), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        data = s.CaneRateWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return self._out(rates.save_draft(request.user, dict(data.validated_data), self.get_object()))

    @extend_schema(tags=TAG, summary="Send a draft rate for approval", request=None, responses=s.CaneRateSerializer)
    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        return self._out(rates.submit(request.user, self.get_object()))

    @extend_schema(
        tags=TAG,
        summary="Approve a rate (not by the person who prepared it)",
        request=s.FinanceRemarksSerializer,
        responses=s.CaneRateSerializer,
    )
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        data = s.FinanceRemarksSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(rates.approve(request.user, self.get_object(), data.validated_data["remarks"]))

    @extend_schema(tags=TAG, summary="Reject a rate", request=s.FinanceReasonSerializer, responses=s.CaneRateSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        data = s.FinanceReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(rates.reject(request.user, self.get_object(), data.validated_data["reason"]))

    @extend_schema(
        tags=TAG,
        summary="Withdraw an approved rate that was never used",
        request=s.FinanceReasonSerializer,
        responses=s.CaneRateSerializer,
    )
    @action(detail=True, methods=["post"])
    def withdraw(self, request, pk=None):
        data = s.FinanceReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(rates.withdraw(request.user, self.get_object(), data.validated_data["reason"]))


# --------------------------------------------------------------------------- calculation
class CalculationView(APIView):
    def get_permissions(self):
        return _perm(Perm.FINANCE_PAYMENTS_PREPARE if self.request.method == "POST" else Perm.FINANCE_VIEW)

    @extend_schema(
        tags=TAG,
        summary="Price accepted deliveries: what is ready, posted, to revise or missing a rate",
        parameters=[OpenApiParameter("season", int), OpenApiParameter("farmer", int), OpenApiParameter("state", str)],
        responses=s.CalculationRowSerializer(many=True),
    )
    def get(self, request):
        rows = credits.calculate(_int(request, "season"), _int(request, "farmer"))
        state = request.query_params.get("state")
        counts = {k: sum(1 for r in rows if r["state"] == k) for k in ("READY", "REVISION", "POSTED", "RATE_MISSING")}
        to_post = sum((r["difference"] for r in rows if r["state"] in ("READY", "REVISION")), ZERO)
        if state:
            rows = [r for r in rows if r["state"] == state]
        return Response(
            {
                "counts": counts,
                "to_post": str(money(to_post)),
                "rows": s.CalculationRowSerializer(rows[:1000], many=True).data,
                "truncated": len(rows) > 1000,
            }
        )

    @extend_schema(
        tags=TAG,
        summary="Post cane credits for deliveries that are ready or need a revision",
        request=s.PostCreditsSerializer,
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        data = s.PostCreditsSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        if not (v["season"] or v["farmer"] or v["deliveries"]):
            raise ValidationError({"season": ["Choose a season, a farmer or deliveries to post."]})
        result = credits.post_credits(
            request.user,
            season_id=v["season"].pk if v["season"] else None,
            farmer_id=v["farmer"].pk if v["farmer"] else None,
            delivery_ids=v["deliveries"] or None,
        )
        return Response(result)


# --------------------------------------------------------------------------- advances, deductions, adjustments
class EntryFilter(django_filters.FilterSet):
    status = django_filters.ChoiceFilter(choices=EntryStatus.choices)
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    season = django_filters.NumberFilter(field_name="season_id")
    date_from = LocalDateFilter(field_name="created_at", bound="from")
    date_to = LocalDateFilter(field_name="created_at", bound="to")


class _EntryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    kind = ""
    model = None
    filterset_class = EntryFilter
    search_fields = ["number", "reference", "farmer__full_name", "farmer__farmer_code"]
    ordering = ["-created_at", "-id"]

    def get_permissions(self):
        if self.action in ("approve", "reject"):
            return _perm(Perm.FINANCE_ENTRIES_APPROVE)
        if self.action == "reverse":
            return _perm(Perm.FINANCE_ENTRIES_APPROVE)
        if self.action in ("create", "cancel"):
            return _perm(Perm.FINANCE_ENTRIES_MANAGE)
        return _perm(Perm.FINANCE_VIEW)

    def get_queryset(self):
        return self.model.objects.select_related("farmer__village", "season", "created_by", "decided_by", "reversed_by")

    def _out(self, entry, code=status.HTTP_200_OK):
        entry = self.get_queryset().get(pk=entry.pk)
        return Response(self.get_serializer(entry).data, status=code)

    def create(self, request, *args, **kwargs):
        data = s.EntryWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        validated = dict(data.validated_data)
        if self.kind == "adjustment" and not validated.get("direction"):
            raise ValidationError({"direction": ["Choose credit or debit."]})
        return self._out(entries.create(request.user, self.kind, validated), status.HTTP_201_CREATED)

    def _decide(self, request, fn, serializer, field):
        data = serializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(fn(request.user, self.get_object(), data.validated_data[field]))

    @extend_schema(tags=TAG, summary="Approve (posts it to the farmer's ledger)", request=s.FinanceRemarksSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._decide(request, entries.approve, s.FinanceRemarksSerializer, "remarks")

    @extend_schema(tags=TAG, summary="Reject", request=s.FinanceReasonSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._decide(request, entries.reject, s.FinanceReasonSerializer, "reason")

    @extend_schema(tags=TAG, summary="Cancel before approval", request=s.FinanceReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._decide(request, entries.cancel, s.FinanceReasonSerializer, "reason")

    @extend_schema(
        tags=TAG, summary="Reverse an approved entry (a new opposite ledger line)", request=s.FinanceReasonSerializer
    )
    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        return self._decide(request, entries.reverse, s.FinanceReasonSerializer, "reason")


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Advances"),
    create=extend_schema(tags=TAG, summary="Record an advance", request=s.EntryWriteSerializer),
)
class AdvanceViewSet(_EntryViewSet):
    kind, model = "advance", Advance
    serializer_class = s.AdvanceSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        farmer_id = _int(self.request, "farmer")
        if farmer_id:
            farmer = Farmer.objects.filter(pk=farmer_id).first()
            context["recovery"] = entries.advance_recovery(farmer) if farmer else {}
        return context

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.filter_queryset(self.get_queryset()))
        recovery = {}
        for farmer_id in {a.farmer_id for a in page}:
            recovery.update(entries.advance_recovery(Farmer.objects.get(pk=farmer_id)))
        return self.get_paginated_response(s.AdvanceSerializer(page, many=True, context={"recovery": recovery}).data)

    def _out(self, entry, code=status.HTTP_200_OK):
        entry = self.get_queryset().get(pk=entry.pk)
        return Response(
            s.AdvanceSerializer(entry, context={"recovery": entries.advance_recovery(entry.farmer)}).data, status=code
        )


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Deductions"),
    create=extend_schema(tags=TAG, summary="Record a deduction", request=s.EntryWriteSerializer),
)
class DeductionViewSet(_EntryViewSet):
    kind, model = "deduction", Deduction
    serializer_class = s.DeductionSerializer

    def get_queryset(self):
        return super().get_queryset().select_related("category", "delivery")


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Adjustments"),
    create=extend_schema(tags=TAG, summary="Record an adjustment", request=s.EntryWriteSerializer),
)
class AdjustmentViewSet(_EntryViewSet):
    kind, model = "adjustment", Adjustment
    serializer_class = s.AdjustmentSerializer

    def get_queryset(self):
        return super().get_queryset().select_related("delivery")


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Deduction categories"),
    create=extend_schema(tags=TAG, summary="Add a deduction category", request=s.DeductionCategoryWriteSerializer),
    partial_update=extend_schema(
        tags=TAG, summary="Change a deduction category", request=s.DeductionCategoryWriteSerializer
    ),
)
class DeductionCategoryViewSet(
    mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet
):
    serializer_class = s.DeductionCategorySerializer
    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW if self.request.method == "GET" else Perm.FINANCE_ENTRIES_APPROVE)

    def get_queryset(self):
        return DeductionCategory.objects.all()

    def create(self, request, *args, **kwargs):
        data = s.DeductionCategoryWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(
            s.DeductionCategorySerializer(entries.save_category(request.user, dict(data.validated_data))).data,
            status=201,
        )

    def update(self, request, *args, **kwargs):
        data = s.DeductionCategoryWriteSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        return Response(
            s.DeductionCategorySerializer(
                entries.save_category(request.user, dict(data.validated_data), self.get_object())
            ).data
        )


# --------------------------------------------------------------------------- payments
class PaymentFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status")
    farmer = django_filters.NumberFilter(field_name="farmer_id")
    season = django_filters.NumberFilter(field_name="season_id")
    method = django_filters.ChoiceFilter(choices=PaymentMethod.choices)
    reconciliation_status = django_filters.CharFilter()
    paid_from = django_filters.DateFilter(field_name="paid_on", lookup_expr="gte")
    paid_to = django_filters.DateFilter(field_name="paid_on", lookup_expr="lte")

    class Meta:
        model = Payment
        fields = ["farmer", "season", "method"]

    def filter_status(self, queryset, name, value):
        values = [v.strip().upper() for v in value.split(",") if v.strip().upper() in PaymentStatus.values]
        return queryset.filter(status__in=values) if values else queryset.none()


_PAY_PERMS = {
    "create": Perm.FINANCE_PAYMENTS_PREPARE,
    "cancel": Perm.FINANCE_PAYMENTS_PREPARE,
    "approve": Perm.FINANCE_PAYMENTS_APPROVE,
    "reverse": Perm.FINANCE_PAYMENTS_APPROVE,
    "paid": Perm.FINANCE_PAYMENTS_RECORD,
    "failed": Perm.FINANCE_PAYMENTS_RECORD,
    "bank_file": Perm.FINANCE_PAYMENTS_RECORD,
    "reconcile": Perm.FINANCE_RECONCILE,
    "result_file": Perm.FINANCE_RECONCILE,
}


def _detail_qs():
    return Payment.objects.select_related(
        "farmer__village", "season", "created_by", "approved_by", "recorded_by", "reconciled_by"
    ).prefetch_related("events", "allocations__delivery")


@extend_schema_view(
    list=extend_schema(tags=TAG, summary="Payments"),
    retrieve=extend_schema(
        tags=TAG, summary="A payment with its history and allocations", responses=s.PaymentDetailSerializer
    ),
    create=extend_schema(
        tags=TAG,
        summary="Prepare a payment (full or partial)",
        request=s.PaymentPrepareSerializer,
        responses={201: s.PaymentDetailSerializer},
    ),
)
class PaymentViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet
):
    """Payments are cancelled, failed or reversed, never edited or deleted."""

    filterset_class = PaymentFilter
    search_fields = ["number", "bank_reference", "farmer__full_name", "farmer__farmer_code"]
    ordering_fields = ["created_at", "paid_on", "amount"]
    ordering = ["-created_at", "-id"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_permissions(self):
        return _perm(_PAY_PERMS.get(self.action, Perm.FINANCE_VIEW))

    def get_queryset(self):
        return (
            Payment.objects.select_related("farmer__village", "season", "created_by", "approved_by")
            if self.action == "list"
            else _detail_qs()
        )

    def get_serializer_class(self):
        return s.PaymentListSerializer if self.action == "list" else s.PaymentDetailSerializer

    def filter_queryset(self, queryset):
        return queryset if self.detail else super().filter_queryset(queryset)

    def _out(self, payment, code=status.HTTP_200_OK):
        return Response(s.PaymentDetailSerializer(_detail_qs().get(pk=payment.pk)).data, status=code)

    def create(self, request, *args, **kwargs):
        data = s.PaymentPrepareSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = dict(data.validated_data)
        farmer = v.pop("farmer")
        request_id = v.pop("client_request_id")
        payment, created = payments.prepare(request.user, farmer, v, request_id)
        return self._out(payment, status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def _with(self, request, serializer, fn, *fields):
        data = serializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self._out(fn(request.user, self.get_object(), *[data.validated_data[f] for f in fields]))

    @extend_schema(tags=TAG, summary="Approve (by someone other than the preparer)", request=s.FinanceRemarksSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._with(request, s.FinanceRemarksSerializer, payments.approve, "remarks")

    @extend_schema(tags=TAG, summary="Cancel an unpaid payment", request=s.FinanceReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return self._with(request, s.FinanceReasonSerializer, payments.cancel, "reason")

    @extend_schema(tags=TAG, summary="Record that the bank paid it", request=s.PaymentPaidSerializer)
    @action(detail=True, methods=["post"])
    def paid(self, request, pk=None):
        return self._with(request, s.PaymentPaidSerializer, payments.record_paid, "bank_reference", "paid_on", "note")

    @extend_schema(tags=TAG, summary="Record that the bank could not pay it", request=s.FinanceReasonSerializer)
    @action(detail=True, methods=["post"])
    def failed(self, request, pk=None):
        return self._with(request, s.FinanceReasonSerializer, payments.record_failed, "reason")

    @extend_schema(
        tags=TAG,
        summary="Reverse a paid payment (returned by the bank or recorded by mistake)",
        request=s.FinanceReasonSerializer,
    )
    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        return self._with(request, s.FinanceReasonSerializer, payments.reverse, "reason")

    @extend_schema(tags=TAG, summary="Reconcile with the bank statement", request=s.ReconcileSerializer)
    @action(detail=True, methods=["post"])
    def reconcile(self, request, pk=None):
        return self._with(
            request, s.ReconcileSerializer, payments.reconcile, "statement_amount", "statement_reference", "note"
        )

    @extend_schema(
        tags=TAG, summary="Payment receipt (each print is counted)", request=None, responses=OpenApiTypes.OBJECT
    )
    @action(detail=True, methods=["post"])
    def receipt(self, request, pk=None):
        payment = payments.print_receipt(request.user, self.get_object())
        return Response(_receipt(payment, request.user))

    @extend_schema(
        tags=TAG,
        summary="Download approved bank transfers as a file for the bank's portal (confidential)",
        request=s.BankFileSerializer,
        responses={(200, "text/csv"): OpenApiTypes.BINARY},
    )
    @action(detail=False, methods=["post"], url_path="bank-file")
    def bank_file(self, request):
        data = s.BankFileSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        chosen = list(
            Payment.objects.select_related("farmer__bank_account").filter(pk__in=data.validated_data["payments"])
        )
        problems = [
            p.number
            for p in chosen
            if p.status != PaymentStatus.APPROVED
            or p.method != PaymentMethod.BANK_TRANSFER
            or not getattr(p.farmer, "bank_account", None)
            or not p.farmer.bank_account.is_verified
            or p.farmer.bank_account.account_last4 != p.account_last4
        ]
        if problems or not chosen:
            raise ServiceError(
                f"Only approved bank transfers to verified, unchanged accounts can be exported. Check: {', '.join(problems) or 'no payments'}.",
                code="invalid_status",
                status_code=409,
            )
        content, filename, content_type = payments.bank_file(request.user, chosen)
        response = HttpResponse(content, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        tags=TAG,
        summary="Check or apply the bank's result file (commit=false to preview)",
        request={
            "multipart/form-data": inline_serializer(
                "PaymentResultFile", {"file": serializers.FileField(), "commit": serializers.BooleanField()}
            )
        },
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["post"], url_path="result-file")
    def result_file(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": ["Choose the bank's result file (CSV)."]})
        commit = str(request.data.get("commit", "false")).lower() == "true"
        return Response(payments.process_result_file(request.user, upload, commit=commit))


def _receipt(payment: Payment, user) -> dict:
    return {
        "factory_name": settings.FACTORY_NAME,
        "copy_number": payment.receipt_print_count,
        "printed_at": timezone.now(),
        "printed_by": user.full_name,
        "payment": s.PaymentDetailSerializer(_detail_qs().get(pk=payment.pk)).data,
        "balance_after": str(statements.farmer_statement(payment.farmer)["balance"]),
    }


# --------------------------------------------------------------------------- ledger, statements, outstanding
def _ledger_page(view, request, queryset):
    """Newest first, each line with the balance after it."""
    queryset = queryset.order_by("-entry_date", "-id")
    page = view.paginate_queryset(queryset, request, view=view) if hasattr(view, "paginate_queryset") else None
    rows = list(page)
    if rows:
        first = rows[0]
        later = queryset.filter(Q(entry_date__gt=first.entry_date) | Q(entry_date=first.entry_date, id__gt=first.id))
        total = queryset.aggregate(t=Sum("amount"))["t"] or ZERO
        running = total - (later.aggregate(t=Sum("amount"))["t"] or ZERO)
        for row in rows:
            row.running_balance = money(running)
            running -= row.amount
    return rows


class LedgerView(APIView, StandardPagination):
    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW)

    @extend_schema(
        tags=TAG,
        summary="A farmer's ledger, newest first, with running balance",
        parameters=[OpenApiParameter("farmer", int, required=True), OpenApiParameter("season", int)],
        responses=s.LedgerEntrySerializer(many=True),
    )
    def get(self, request):
        farmer = get_object_or_404(Farmer, pk=_int(request, "farmer") or 0)
        qs = LedgerEntry.objects.filter(farmer=farmer).select_related("season", "delivery", "payment", "posted_by")
        season = _int(request, "season")
        if season:
            qs = qs.filter(season_id=season)
        rows = _ledger_page(self, request, qs)
        return self.get_paginated_response(s.LedgerEntrySerializer(rows, many=True).data)


class StatementView(APIView):
    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW)

    @extend_schema(
        tags=TAG,
        summary="A farmer's account summary",
        parameters=[OpenApiParameter("season", int)],
        responses=OpenApiTypes.OBJECT,
    )
    def get(self, request, farmer_id: int):
        farmer = get_object_or_404(Farmer, pk=farmer_id)
        return Response(
            {
                **statements.farmer_statement(farmer, _int(request, "season")),
                "available_to_pay": str(payments.available_to_pay(farmer)),
            }
        )


class OutstandingView(APIView, StandardPagination):
    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW)

    @extend_schema(
        tags=TAG,
        summary="Farmers with money due (or owing)",
        parameters=[OpenApiParameter("season", int), OpenApiParameter("search", str), OpenApiParameter("owing", bool)],
        responses=s.OutstandingSerializer(many=True),
    )
    def get(self, request):
        qs = statements.outstanding_queryset(_int(request, "season"))
        qs = qs.filter(balance__lt=0) if request.query_params.get("owing") == "true" else qs.filter(balance__gt=0)
        term = (request.query_params.get("search") or "").strip()
        if term:
            qs = qs.filter(Q(full_name__icontains=term) | Q(farmer_code__icontains=term) | Q(mobile__icontains=term))
        page = self.paginate_queryset(qs.order_by("-balance", "id"), request, view=self)
        totals = qs.aggregate(t=Sum("balance"))
        response = self.get_paginated_response(s.OutstandingSerializer(page, many=True).data)
        response.data["meta"]["total_amount"] = str(money(totals["t"] or ZERO))
        return response


class FinanceSummaryView(APIView):
    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW)

    @extend_schema(tags=TAG, summary="Figures for the finance dashboard", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(statements.dashboard())


# --------------------------------------------------------------------------- farmer portal
def _own(request) -> Farmer:
    farmer = Farmer.objects.filter(user=request.user).first()
    if farmer is None:
        raise ServiceError("No farmer record is linked to this account.", code="not_found", status_code=404)
    return farmer


class OwnStatementView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="My cane payments summary",
        parameters=[OpenApiParameter("season", int)],
        responses=OpenApiTypes.OBJECT,
    )
    def get(self, request):
        return Response(statements.farmer_statement(_own(request), _int(request, "season")))


class OwnLedgerView(APIView, StandardPagination):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="My account ledger", responses=s.OwnLedgerEntrySerializer(many=True))
    def get(self, request):
        qs = LedgerEntry.objects.filter(farmer=_own(request)).select_related("season", "delivery", "payment")
        rows = _ledger_page(self, request, qs)
        return self.get_paginated_response(s.OwnLedgerEntrySerializer(rows, many=True).data)


class OwnReceiptView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(tags=TAG_PORTAL, summary="Receipt for one of my paid payments", responses=OpenApiTypes.OBJECT)
    def get(self, request, payment_id: int):
        payment = get_object_or_404(Payment, pk=payment_id, farmer=_own(request), status=PaymentStatus.PAID)
        data = s.PaymentDetailSerializer(_detail_qs().get(pk=payment.pk)).data
        for key in (
            "created_by_name",
            "approved_by_name",
            "recorded_by_name",
            "reconciled_by_name",
            "events",
            "created_by_id",
            "recorded_by_id",
        ):
            data.pop(key, None)
        return Response({"factory_name": settings.FACTORY_NAME, "payment": data})


def _statement_response(request, farmer: Farmer):
    from apps.seasons.models import Season

    from .services import documents

    season_id = _int(request, "season")
    fmt = request.query_params.get("file_format", "pdf")
    if fmt == "csv":
        content, filename, content_type = documents.statement_csv(request.user, farmer, season_id)
    else:
        season = Season.objects.filter(pk=season_id).first() if season_id else None
        content, filename, content_type = documents.statement_pdf(
            request.user, farmer, season_id, season.name if season else ""
        )
    response = HttpResponse(content, content_type=content_type)
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Cache-Control"] = "private, no-store"
    return response


_statement_params = [OpenApiParameter("file_format", str, enum=["pdf", "csv"]), OpenApiParameter("season", int)]


class StatementDownloadView(APIView):
    def get_permissions(self):
        return _perm(Perm.FINANCE_VIEW)

    @extend_schema(
        tags=TAG,
        summary="Download a farmer's statement (PDF or CSV)",
        parameters=_statement_params,
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request, farmer_id: int):
        return _statement_response(request, get_object_or_404(Farmer.objects.select_related("village"), pk=farmer_id))


class OwnStatementDownloadView(APIView):
    permission_classes = [IsFarmer]

    @extend_schema(
        tags=TAG_PORTAL,
        summary="Download my statement (PDF or CSV)",
        parameters=_statement_params,
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request):
        return _statement_response(request, Farmer.objects.select_related("village").get(pk=_own(request).pk))
