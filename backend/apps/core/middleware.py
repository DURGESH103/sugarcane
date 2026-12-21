import logging
import re
import time
import uuid

from django.conf import settings

from .context import RequestContext, reset_context, set_context

logger = logging.getLogger("sugarcane.request")
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9\-]{8,64}$")


def client_ip_from_request(request) -> str | None:
    """Return the client IP, trusting X-Forwarded-For only behind configured proxies."""
    num_proxies = settings.REST_FRAMEWORK.get("NUM_PROXIES") or 0
    if num_proxies:
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if len(parts) >= num_proxies:
            return parts[-num_proxies]
    return request.META.get("REMOTE_ADDR")


class RequestContextMiddleware:
    """Assigns a request id, captures client details and writes an access log line."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        incoming = request.META.get("HTTP_X_REQUEST_ID", "")
        request_id = incoming if _REQUEST_ID_RE.match(incoming) else uuid.uuid4().hex
        ctx = RequestContext(
            request_id=request_id,
            client_ip=client_ip_from_request(request),
            user_agent=request.META.get("HTTP_USER_AGENT", "")[:255],
        )
        request.request_id = request_id
        token = set_context(ctx)
        started = time.perf_counter()
        try:
            response = self.get_response(request)
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000, 1)
            reset_context(token)
        response["X-Request-ID"] = request_id
        if request.path.startswith("/api/"):
            logger.info(
                "%s %s %s %sms",
                request.method,
                request.path,
                response.status_code,
                duration_ms,
                extra={"request_id": request_id, "user_id": ctx.user_id, "client_ip": ctx.client_ip},
            )
        return response
