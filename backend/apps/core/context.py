"""Per-request context (request id, client ip, user) shared with logging and auditing."""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass
class RequestContext:
    request_id: str = "-"
    client_ip: str | None = None
    user_agent: str = ""
    user_id: int | None = None
    extra: dict = field(default_factory=dict)


_current: ContextVar[RequestContext | None] = ContextVar("sc_request_context", default=None)


def get_context() -> RequestContext:
    ctx = _current.get()
    return ctx if ctx is not None else RequestContext()


def set_context(ctx: RequestContext | None):
    return _current.set(ctx)


def reset_context(token) -> None:
    _current.reset(token)
