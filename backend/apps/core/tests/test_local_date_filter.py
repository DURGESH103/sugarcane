"""Date filters on date-time columns must work on MySQL without its time zone tables."""

from datetime import datetime, timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog

pytestmark = pytest.mark.django_db


def _at(local: datetime) -> datetime:
    return timezone.make_aware(local, timezone.get_current_timezone())


def test_audit_log_date_range_uses_the_factory_day(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    day = timezone.localdate() - timedelta(days=3)
    inside = AuditLog.objects.create(action=AuditAction.LOGIN, entity_label="late evening")
    before = AuditLog.objects.create(action=AuditAction.LOGIN, entity_label="previous night")
    # 23:30 India time is 18:00 UTC the same day; 23:59 the day before must stay out.
    AuditLog.objects.filter(pk=inside.pk).update(
        created_at=_at(datetime.combine(day, datetime.min.time()) + timedelta(hours=23, minutes=30))
    )
    AuditLog.objects.filter(pk=before.pk).update(
        created_at=_at(datetime.combine(day, datetime.min.time()) - timedelta(minutes=1))
    )
    rows = client.get("/api/v1/audit-logs/", {"date_from": day.isoformat(), "date_to": day.isoformat()}).json()["data"]
    labels = [r["entity_label"] for r in rows]
    assert "late evening" in labels and "previous night" not in labels


def test_farmer_registered_date_filter(auth_client, django_db_setup):
    from apps.farmers.models import Farmer
    from apps.farmers.tests.conftest import bank, personal  # noqa: F401

    client, _ = auth_client("SUPER_ADMIN")
    today = timezone.localdate().isoformat()
    total = Farmer.objects.count()
    r = client.get("/api/v1/farmers/", {"registered_from": today, "registered_to": today})
    assert r.status_code == 200 and r.json()["meta"]["pagination"]["total"] == total
