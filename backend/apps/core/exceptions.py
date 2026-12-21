"""Consistent error responses: ``{"success": false, "error": {code, message, fields}}``."""

import logging

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.http import Http404
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler

from .context import get_context

logger = logging.getLogger("sugarcane.errors")


class ServiceError(exceptions.APIException):
    """A business-rule violation raised from the service layer."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "The request could not be completed."
    default_code = "service_error"

    def __init__(self, message=None, code=None, status_code=None, fields=None):
        super().__init__(detail=message or self.default_detail, code=code or self.default_code)
        if status_code:
            self.status_code = status_code
        self.fields = fields or {}
        self.error_code = code or self.default_code


def _flatten(detail):
    if isinstance(detail, list):
        return [str(item) for item in detail]
    if isinstance(detail, dict):
        return {key: _flatten(value) for key, value in detail.items()}
    return [str(detail)]


def _error_body(code, message, fields=None, **extra):
    body = {"success": False, "error": {"code": code, "message": message, "fields": fields or {}}}
    body["error"].update(extra)
    body["error"]["request_id"] = get_context().request_id
    return body


def api_exception_handler(exc, context):
    if isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()

    response = exception_handler(exc, context)
    if response is None:
        logger.exception("Unhandled error while processing request", exc_info=exc)
        return Response(
            _error_body("server_error", "An unexpected error occurred. Please try again later."),
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(exc, ServiceError):
        body = _error_body(exc.error_code, str(exc.detail), exc.fields)
    elif isinstance(exc, exceptions.ValidationError):
        detail = exc.detail
        fields = {}
        message = "Please correct the highlighted fields."
        if isinstance(detail, dict):
            fields = _flatten(detail)
            non_field = fields.pop("non_field_errors", None)
            if non_field:
                message = non_field[0]
        else:
            items = _flatten(detail)
            message = items[0] if items else message
        body = _error_body("validation_error", message, fields)
    elif isinstance(exc, exceptions.Throttled):
        body = _error_body(
            "throttled",
            "Too many requests. Please wait before trying again.",
            retry_after=exc.wait and int(exc.wait),
        )
    else:
        codes = exc.get_codes() if hasattr(exc, "get_codes") else None
        code = codes if isinstance(codes, str) else getattr(exc, "default_code", "error")
        detail = exc.detail
        if isinstance(detail, dict):
            message = str(detail.get("detail", exc.default_detail))
            code = detail.get("code", code)
            if isinstance(code, list):
                code = code[0]
        else:
            message = str(detail)
        body = _error_body(str(code), message)

    response.data = body
    return response
