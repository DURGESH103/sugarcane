import logging

from apps.core.context import get_context

from .models import AuditLog

logger = logging.getLogger("sugarcane.audit")

# Keys that must never be written to the audit trail even if passed by mistake.
_REDACTED_KEYS = {
    "password",
    "new_password",
    "current_password",
    "code",
    "otp",
    "token",
    "refresh",
    "access",
    "account_number",
}


def _redact(changes):
    if isinstance(changes, dict):
        return {k: ("[redacted]" if k in _REDACTED_KEYS else _redact(v)) for k, v in changes.items()}
    if isinstance(changes, list):
        return [_redact(v) for v in changes]
    return changes


def record(action, *, actor=None, entity=None, entity_type="", entity_id="", entity_label="", changes=None):
    """Write an audit entry. Request metadata is taken from the current request context."""
    ctx = get_context()
    if entity is not None:
        entity_type = entity_type or entity._meta.label
        entity_id = entity_id or str(entity.pk)
        entity_label = entity_label or str(entity)[:200]
    entry = AuditLog.objects.create(
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=str(actor)[:200] if actor is not None else "",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        entity_label=entity_label[:200],
        changes=_redact(changes or {}),
        ip_address=ctx.client_ip,
        user_agent=ctx.user_agent,
        request_id=ctx.request_id if ctx.request_id != "-" else "",
    )
    logger.info("audit %s entity=%s:%s", action, entity_type, entity_id)
    return entry
