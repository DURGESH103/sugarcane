import logging

from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .context import get_context

logger = logging.getLogger("sugarcane.health")


class HealthView(APIView):
    """Liveness/readiness probe. Reports database and cache connectivity only."""

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=["System"],
        responses=inline_serializer(
            "Health",
            {"status": serializers.CharField(), "database": serializers.CharField(), "cache": serializers.CharField()},
        ),
    )
    def get(self, request):
        checks = {"database": "ok", "cache": "ok"}
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
        except Exception:  # noqa: BLE001 - health check must not raise
            logger.exception("Database health check failed")
            checks["database"] = "unavailable"
        try:
            cache.set("health:ping", "1", 5)
            if cache.get("health:ping") != "1":
                raise RuntimeError("cache read-back failed")
        except Exception:  # noqa: BLE001
            logger.exception("Cache health check failed")
            checks["cache"] = "unavailable"
        healthy = all(v == "ok" for v in checks.values())
        return Response({"status": "ok" if healthy else "degraded", **checks}, status=200 if healthy else 503)


def _json_error(code, message, status):
    return JsonResponse(
        {
            "success": False,
            "error": {"code": code, "message": message, "fields": {}, "request_id": get_context().request_id},
        },
        status=status,
    )


def json_400(request, exception=None):
    return _json_error("bad_request", "The request could not be processed.", 400)


def json_403(request, exception=None):
    return _json_error("permission_denied", "You do not have permission to perform this action.", 403)


def json_404(request, exception=None):
    return _json_error("not_found", "The requested resource was not found.", 404)


def json_500(request):
    return _json_error("server_error", "An unexpected error occurred. Please try again later.", 500)
