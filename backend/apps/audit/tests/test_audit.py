import pytest

from apps.audit import services as audit
from apps.audit.models import AuditAction, AuditLog

pytestmark = pytest.mark.django_db


def test_entries_are_immutable(make_user):
    entry = audit.record(AuditAction.LOGIN, actor=make_user("ACCOUNTANT"))
    entry.action = AuditAction.LOGOUT
    with pytest.raises(RuntimeError):
        entry.save()
    with pytest.raises(RuntimeError):
        entry.delete()


def test_sensitive_values_are_redacted():
    entry = audit.record(AuditAction.PASSWORD_CHANGED, changes={"password": "x", "nested": {"code": "123456"}, "ok": 1})
    assert entry.changes == {"password": "[redacted]", "nested": {"code": "[redacted]"}, "ok": 1}


def test_request_metadata_is_captured(auth_client):
    client, user = auth_client("ACCOUNTANT")
    entry = AuditLog.objects.filter(action=AuditAction.LOGIN, actor=user).get()
    assert entry.ip_address == "10.0.0.2"
    assert len(entry.request_id) >= 8


def test_audit_api_filters_and_is_read_only(auth_client):
    admin, user = auth_client("SUPER_ADMIN")
    body = admin.get("/api/v1/audit-logs/", {"action": AuditAction.LOGIN, "actor": user.pk}).json()
    assert body["meta"]["pagination"]["total"] == 1
    entry_id = body["data"][0]["id"]
    assert admin.delete(f"/api/v1/audit-logs/{entry_id}/").status_code == 405
    assert admin.patch(f"/api/v1/audit-logs/{entry_id}/", {}, format="json").status_code == 405


def test_audit_actions_catalog(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    actions = admin.get("/api/v1/audit-logs/actions/").json()["data"]
    assert {"value": "AUTH_LOGIN", "label": "Signed in"} in actions
