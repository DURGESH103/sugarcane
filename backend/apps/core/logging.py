import logging

from .context import get_context


class RequestContextFilter(logging.Filter):
    """Adds request_id, user_id and client_ip to every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        ctx = get_context()
        if not hasattr(record, "request_id"):
            record.request_id = ctx.request_id
        if not hasattr(record, "user_id"):
            record.user_id = ctx.user_id
        if not hasattr(record, "client_ip"):
            record.client_ip = ctx.client_ip
        return True
