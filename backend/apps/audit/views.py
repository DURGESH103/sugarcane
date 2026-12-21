from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.constants import Perm
from apps.accounts.permissions import HasPermission

from .filters import AuditLogFilter
from .models import AuditAction, AuditLog
from .serializers import AuditLogSerializer


@extend_schema_view(
    list=extend_schema(tags=["Audit"], summary="List audit log entries"),
    retrieve=extend_schema(tags=["Audit"], summary="Get one audit log entry"),
)
class AuditLogViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Read-only audit trail. Entries can never be edited or removed through the API."""

    queryset = AuditLog.objects.all()
    serializer_class = AuditLogSerializer
    permission_classes = [HasPermission.require(Perm.AUDIT_VIEW)]
    filterset_class = AuditLogFilter
    search_fields = ["actor_label", "entity_label", "entity_id", "request_id", "ip_address"]
    ordering_fields = ["created_at", "action"]

    @extend_schema(tags=["Audit"], summary="List available audit actions")
    @action(detail=False, methods=["get"], pagination_class=None, filterset_class=None)
    def actions(self, request):
        return Response([{"value": value, "label": label} for value, label in AuditAction.choices])
