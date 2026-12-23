from django.http import FileResponse, HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission, IsStaffUser
from apps.core.exceptions import ServiceError
from apps.core.pagination import StandardPagination

from .models import FactoryProfile
from .serializers import FactoryProfileSerializer
from .services import analytics, engine
from .services import profile as profile_service
from .services.filters import CHOICES, LABELS


class ReportPagination(StandardPagination):
    page_size = 50
    max_page_size = 1000  # the print view loads up to 1,000 rows; larger reports are printed from the PDF


def _report_info(report, user) -> dict:
    return {
        "key": report.key,
        "title": report.title,
        "group": report.group,
        "description": report.description,
        "date_basis": report.date_basis,
        "filters": [
            {
                "key": k,
                "label": LABELS[k],
                "required": k in report.required,
                "choices": [{"value": v, "label": label} for v, label in CHOICES[k].choices] if k in CHOICES else None,
            }
            for k in report.filters
        ],
        "can_export": user.has_app_permission(report.export_permission),
    }


class ReportCatalogView(APIView):
    permission_classes = [IsStaffUser]

    @extend_schema(tags=["Reports"], summary="Reports I can open", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response([_report_info(r, request.user) for r in engine.visible_reports(request.user)])


FILTER_PARAMS = [OpenApiParameter(name, str, description=label) for name, label in LABELS.items()] + [
    OpenApiParameter("page", int),
    OpenApiParameter("page_size", int),
]


class ReportView(APIView):
    """One page of a report's rows, its totals and summary. Totals cover every row, not only this page."""

    permission_classes = [IsStaffUser]

    @extend_schema(tags=["Reports"], summary="Run a report", parameters=FILTER_PARAMS, responses=OpenApiTypes.OBJECT)
    def get(self, request, key: str):
        report = engine.get(key)
        engine.check_access(report, request.user)
        f, result = engine.run(report, request.query_params, request.user)
        columns = report.columns(request.user)
        paginator = ReportPagination()
        page_size = paginator.get_page_size(request)
        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        pages = max(1, -(-result.count // page_size))
        page = min(page, pages)
        start = (page - 1) * page_size
        rows = engine.rows(result, start, start + page_size)
        return Response(
            {
                "success": True,
                "data": {
                    "report": _report_info(report, request.user),
                    "columns": [{"key": c.key, "label": c.label, "kind": c.kind, "total": c.total} for c in columns],
                    "rows": [engine.json_row(r, columns) for r in rows],
                    "totals": {
                        c.key: engine.as_json(result.totals[c.key], c.kind) for c in columns if c.key in result.totals
                    }
                    or None,
                    "summary": [{**s, "value": engine.as_json(s["value"], s["kind"])} for s in result.summary],
                    "applied": f.applied,
                    "generated_at": timezone.now(),
                },
                "meta": {
                    "pagination": {"page": page, "page_size": page_size, "total": result.count, "total_pages": pages}
                },
            }
        )


class ReportExportView(APIView):
    permission_classes = [IsStaffUser]

    @extend_schema(
        tags=["Reports"],
        summary="Export a report (Excel, CSV or PDF)",
        parameters=[OpenApiParameter("file_format", str, enum=list(engine.FORMATS)), *FILTER_PARAMS[:-2]],
        responses={(200, "application/octet-stream"): OpenApiTypes.BINARY},
    )
    def get(self, request, key: str):
        report = engine.get(key)
        fmt = request.query_params.get("file_format", "xlsx")
        content, filename, content_type = engine.export(report, request.query_params, fmt, request.user)
        response = HttpResponse(content, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "private, no-store"
        return response


class AnalyticsOverviewView(APIView):
    permission_classes = [IsStaffUser]

    @extend_schema(tags=["Reports"], summary="Management dashboard figures", responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(analytics.overview(request.user))


class FactoryProfileView(APIView):
    """Any staff member can read the factory details (they are printed on documents); only
    administrators with settings.manage change them."""

    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_permissions(self):
        if self.request.method == "GET":
            return [IsStaffUser()]
        return [HasPermission.require(Perm.SETTINGS_MANAGE)()]

    @extend_schema(tags=["Reports"], summary="Factory details for reports", responses=FactoryProfileSerializer)
    def get(self, request):
        return Response(FactoryProfileSerializer(FactoryProfile.load()).data)

    @extend_schema(
        tags=["Reports"],
        summary="Change the factory details",
        request={"multipart/form-data": OpenApiTypes.OBJECT, "application/json": FactoryProfileSerializer},
        responses=FactoryProfileSerializer,
    )
    def put(self, request):
        current = FactoryProfile.load()
        serializer = FactoryProfileSerializer(current, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        remove = str(request.data.get("remove_logo", "")).lower() in ("1", "true", "yes")
        saved = profile_service.save(request.user, serializer.validated_data, request.FILES.get("logo"), remove)
        return Response(FactoryProfileSerializer(saved).data)


class FactoryLogoView(APIView):
    permission_classes = [IsAuthenticated, IsStaffUser]

    @extend_schema(
        tags=["Reports"], summary="The factory logo image", responses={(200, "image/*"): OpenApiTypes.BINARY}
    )
    def get(self, request):
        profile = FactoryProfile.load()
        if not profile.logo:
            raise ServiceError("No logo has been uploaded.", code="not_found", status_code=404)
        response = FileResponse(profile.logo.open("rb"), content_type=profile.logo_content_type or "image/png")
        response["Cache-Control"] = "private, max-age=300"
        response["X-Content-Type-Options"] = "nosniff"
        return response
