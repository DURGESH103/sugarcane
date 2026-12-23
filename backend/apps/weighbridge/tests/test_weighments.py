"""Weighment workflow: gross in, tare out, confirm; manual fallback; duplicates; void; corrections."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.procurement.models import CaneDelivery, DeliveryStatus
from apps.weighbridge.models import DeviceReading, Weighment, WeighmentStatus

pytestmark = pytest.mark.django_db
URL = "/api/v1/weighments/"


@pytest.fixture
def operator(auth_client):
    client, user = auth_client("WEIGHBRIDGE_OPERATOR")
    return client


def gross(client, delivery, device, *, reading=None, weight=None, notes=""):
    body = {"delivery": delivery.pk, "device": device.pk}
    body.update(
        {"source": "DEVICE", "reading": reading}
        if reading
        else {"source": "MANUAL", "weight_kg": str(weight), "notes": notes}
    )
    return client.post(URL, body, format="json")


def tare(client, weighment_id, device, *, reading=None, weight=None, notes=""):
    body = {"device": device.pk}
    body.update(
        {"source": "DEVICE", "reading": reading}
        if reading
        else {"source": "MANUAL", "weight_kg": str(weight), "notes": notes}
    )
    return client.post(f"{URL}{weighment_id}/tare/", body, format="json")


def test_two_weighings_from_the_weighbridge_accept_the_delivery(
    operator, device, arrived, send_reading, sms_outbox, farmer, django_capture_on_commit_callbacks
):
    r = gross(operator, arrived, device, reading=send_reading(24560))
    assert r.status_code == 201, r.content
    w = r.json()["data"]
    assert w["slip_number"] == "WS-2627-000001" and w["status"] == "IN_PROGRESS"
    assert w["gross_kg"] == "24560.000" and w["gross_source"] == "DEVICE" and w["gross_device"]["code"] == "WB-1"
    assert w["gross_reading"]["raw_frame"] == "ST,GS,24560kg"
    arrived.refresh_from_db()
    assert arrived.weighment_status == "IN_PROGRESS"

    r = tare(operator, w["id"], device, reading=send_reading(8120))
    assert r.json()["data"]["net_kg"] == "16440.000"
    with django_capture_on_commit_callbacks(execute=True):
        r = operator.post(f"{URL}{w['id']}/confirm/", {}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "COMPLETED"

    arrived.refresh_from_db()
    assert arrived.status == DeliveryStatus.ACCEPTED and arrived.weighment_status == "COMPLETED"
    assert arrived.accepted_weight_kg == Decimal("16440") and arrived.open_vehicle_key is None
    assert [e.event for e in arrived.events.all()][-2:] == ["WEIGHMENT_STARTED", "ACCEPTED"]
    assert any("164.40 qtl" in m["message"] for m in sms_outbox if m["to"].endswith(farmer.mobile))
    assert farmer.user.notifications.filter(title="Cane delivery weighed").exists()


def test_manual_entry_needs_permission_and_a_reason(auth_client, device, arrived):
    operator, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = gross(operator, arrived, device, weight=24000, notes="")
    assert r.status_code == 400 and "notes" in r.json()["error"]["fields"]
    r = gross(operator, arrived, device, weight=24000, notes="Indicator display failed")
    assert r.status_code == 201 and r.json()["data"]["gross_source"] == "MANUAL"
    assert r.json()["data"]["gross_notes"] == "Indicator display failed"
    # The manual permission can be withdrawn from a user or role.
    from apps.accounts.models import Permission, RolePermission

    RolePermission.objects.filter(
        role__code="WEIGHBRIDGE_OPERATOR", permission=Permission.objects.get(code="weighbridge.manual")
    ).delete()
    other, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = tare(other, r.json()["data"]["id"], device, weight=8000, notes="Indicator display failed")
    assert r.status_code == 403


@pytest.mark.parametrize(
    ("weight", "message"),
    [(0, "more than zero"), (-5, "more than zero"), (100, "below the minimum"), (70000, "above the capacity")],
)
def test_weight_limits(operator, device, arrived, weight, message):
    r = gross(operator, arrived, device, weight=weight, notes="Indicator display failed")
    assert r.status_code == 400
    assert message in str(r.json()["error"])


def test_tare_must_be_less_than_gross(operator, device, arrived):
    w = gross(operator, arrived, device, weight=20000, notes="Display not working").json()["data"]
    r = tare(operator, w["id"], device, weight=20000, notes="Display not working")
    assert r.status_code == 400 and "less than the gross" in r.json()["error"]["message"]
    assert tare(operator, w["id"], device, weight=21000, notes="Display not working").status_code == 400
    assert tare(operator, w["id"], device, weight=7000, notes="Display not working").status_code == 200
    # A second tare is refused: the first is preserved.
    assert tare(operator, w["id"], device, weight=6000, notes="Display not working").status_code == 409


def test_unstable_stale_or_foreign_readings_are_refused(operator, device, arrived, send_reading, admin):
    from apps.weighbridge.services import devices as device_service

    r = gross(operator, arrived, device, reading=send_reading(24000, stable=False))
    assert r.status_code == 400 and "not stable" in r.json()["error"]["message"]

    old = send_reading(24000)
    DeviceReading.objects.filter(reading_id=old).update(received_at=timezone.now() - timedelta(seconds=60))
    r = gross(operator, arrived, device, reading=old)
    assert r.status_code == 409 and r.json()["error"]["code"] == "stale_reading"

    other = device_service.save_device(
        admin, {"code": "WB-7", "name": "Other", "connection_type": "SIMULATOR", "capacity_kg": Decimal("60000")}
    )
    r = gross(operator, arrived, other, reading=send_reading(24000))
    assert r.status_code == 400 and "did not come from" in r.json()["error"]["message"]


def test_a_reading_backs_one_capture_only(operator, device, make_arrived, send_reading):
    first, second = make_arrived(), make_arrived()
    reading = send_reading(24000)
    w = gross(operator, first, device, reading=reading).json()["data"]
    r = gross(operator, second, device, reading=reading)
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_reading"
    r = tare(operator, w["id"], device, reading=reading)
    assert r.status_code == 409


def test_one_live_weighment_per_delivery(operator, device, arrived, admin, season, farmer, variety):
    assert gross(operator, arrived, device, weight=24000, notes="Display not working").status_code == 201
    r = gross(operator, arrived, device, weight=24000, notes="Display not working")
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_weighment"

    from apps.procurement.services import deliveries as delivery_service

    not_arrived, _ = delivery_service.create_delivery(admin, {"farmer": farmer, "variety": variety})
    assert gross(operator, not_arrived, device, weight=24000, notes="Display not working").status_code == 409


def test_void_lets_the_delivery_be_weighed_again(operator, device, arrived):
    w = gross(operator, arrived, device, weight=24000, notes="Wrong vehicle on scale").json()["data"]
    assert operator.post(f"{URL}{w['id']}/void/", {"reason": "no"}, format="json").status_code == 400
    r = operator.post(f"{URL}{w['id']}/void/", {"reason": "Wrong vehicle was on the scale"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "VOIDED"
    arrived.refresh_from_db()
    assert arrived.weighment_status == "PENDING"
    again = gross(operator, arrived, device, weight=23900, notes="Display not working")
    assert again.status_code == 201 and again.json()["data"]["slip_number"].endswith("000002")
    assert Weighment.objects.filter(delivery=arrived).count() == 2  # the voided one is kept


def _completed(operator, delivery, device, g=24000, t=8000):
    w = gross(operator, delivery, device, weight=g, notes="Display not working").json()["data"]
    tare(operator, w["id"], device, weight=t, notes="Display not working")
    operator.post(f"{URL}{w['id']}/confirm/", {}, format="json")
    return w["id"]


def test_completed_weighments_cannot_be_voided_or_reweighed(operator, device, arrived):
    wid = _completed(operator, arrived, device)
    assert operator.post(f"{URL}{wid}/void/", {"reason": "Changed my mind"}, format="json").status_code == 409
    assert operator.post(f"{URL}{wid}/confirm/", {}, format="json").status_code == 409
    assert operator.delete(f"{URL}{wid}/").status_code == 405


def test_correction_needs_a_second_person_and_keeps_the_original(auth_client, operator, device, arrived):
    wid = _completed(operator, arrived, device)
    r = operator.post(
        f"{URL}{wid}/corrections/", {"field": "TARE", "corrected_kg": "7900", "reason": "short"}, format="json"
    )
    assert r.status_code == 400
    r = operator.post(
        f"{URL}{wid}/corrections/",
        {"field": "TARE", "corrected_kg": "7900", "reason": "Trolley side boards were left on the scale"},
        format="json",
    )
    assert r.status_code == 201
    correction = r.json()["data"]
    again = operator.post(
        f"{URL}{wid}/corrections/",
        {"field": "TARE", "corrected_kg": "7800", "reason": "Trolley side boards were left on"},
        format="json",
    )
    assert again.status_code == 409

    # The operator cannot approve; nor can a manager approve their own request.
    assert (
        operator.post(f"/api/v1/weighment-corrections/{correction['id']}/approve/", {}, format="json").status_code
        == 403
    )
    manager, _ = auth_client("FACTORY_MANAGER")
    r = manager.post(
        f"/api/v1/weighment-corrections/{correction['id']}/approve/", {"remarks": "Checked CCTV"}, format="json"
    )
    assert r.status_code == 200 and r.json()["data"]["status"] == "APPROVED"

    w = operator.get(f"{URL}{wid}/").json()["data"]
    assert w["tare_kg"] == "8000.000"  # original reading preserved
    assert w["effective_tare_kg"] == "7900.000" and w["net_kg"] == "16100.000" and w["is_corrected"] is True
    arrived.refresh_from_db()
    assert arrived.accepted_weight_kg == Decimal("16100")
    assert arrived.events.filter(event="WEIGHT_CORRECTED").exists()


def test_self_approval_and_rejection(auth_client, device, arrived):
    admin_client, _ = auth_client("SUPER_ADMIN")
    wid = _completed(admin_client, arrived, device)
    c = admin_client.post(
        f"{URL}{wid}/corrections/",
        {"field": "GROSS", "corrected_kg": "24100", "reason": "Indicator was zeroed wrongly"},
        format="json",
    ).json()["data"]
    r = admin_client.post(f"/api/v1/weighment-corrections/{c['id']}/approve/", {}, format="json")
    assert r.status_code == 403 and r.json()["error"]["code"] == "same_person"
    manager, _ = auth_client("FACTORY_MANAGER")
    assert (
        manager.post(f"/api/v1/weighment-corrections/{c['id']}/reject/", {"remarks": ""}, format="json").status_code
        == 400
    )
    r = manager.post(
        f"/api/v1/weighment-corrections/{c['id']}/reject/",
        {"remarks": "Indicator log shows the original"},
        format="json",
    )
    assert r.json()["data"]["status"] == "REJECTED"
    arrived.refresh_from_db()
    assert arrived.accepted_weight_kg == Decimal("16000")


def test_corrections_cannot_make_net_zero(operator, device, arrived):
    wid = _completed(operator, arrived, device)
    r = operator.post(
        f"{URL}{wid}/corrections/",
        {"field": "TARE", "corrected_kg": "24000", "reason": "Wrong tare captured here"},
        format="json",
    )
    assert r.status_code == 400


def test_slip_copies_are_counted(operator, device, arrived, settings):
    settings.FACTORY_NAME = "Test Sugar Mills"
    w = gross(operator, arrived, device, weight=24000, notes="Display not working").json()["data"]
    assert operator.post(f"{URL}{w['id']}/slip/").status_code == 409  # not confirmed yet
    wid = w["id"]
    tare(operator, wid, device, weight=8000, notes="Display not working")
    operator.post(f"{URL}{wid}/confirm/", {}, format="json")
    first = operator.post(f"{URL}{wid}/slip/").json()["data"]
    second = operator.post(f"{URL}{wid}/slip/").json()["data"]
    assert (first["copy_number"], second["copy_number"]) == (1, 2) and first["factory_name"] == "Test Sugar Mills"


def test_summary_report_and_export(operator, auth_client, device, make_arrived, send_reading):
    _completed(operator, make_arrived(), device, 24000, 8000)
    w = gross(operator, make_arrived(), device, reading=send_reading(22000)).json()["data"]
    manager, _ = auth_client("FACTORY_MANAGER")
    summary = manager.get(f"{URL}summary/").json()["data"]
    assert summary["today"]["completed"] == 1 and summary["today"]["manual"] == 1
    assert summary["waiting_tare"] == 1 and summary["devices"][0]["code"] == "WB-1"
    report = manager.get(f"{URL}report/", {"group_by": "device"}).json()["data"]
    assert report["totals"]["weighments"] == 1 and report["rows"][0]["label"] == "WB-1"
    assert Decimal(str(report["totals"]["net_kg"])) == Decimal("16000")
    r = manager.get(f"{URL}export/", {"file_format": "csv"})
    assert r.status_code == 200 and w["slip_number"] in r.content.decode("utf-8-sig")
    assert manager.get(f"{URL}report/export/", {"file_format": "xlsx"}).status_code == 200
    assert operator.get(f"{URL}export/").status_code == 403
    today = timezone.localdate().isoformat()
    assert manager.get(URL, {"date_from": today, "date_to": today}).json()["meta"]["pagination"]["total"] == 2
    day_report = manager.get(f"{URL}report/", {"group_by": "day"}).json()["data"]
    assert day_report["rows"][0]["key"] == today


@pytest.mark.parametrize(
    ("role", "can_weigh"),
    [
        ("SUPER_ADMIN", True),
        ("FACTORY_MANAGER", False),
        ("WEIGHBRIDGE_OPERATOR", True),
        ("ACCOUNTANT", False),
        ("REGISTRATION_OFFICER", False),
    ],
)
def test_who_can_weigh(auth_client, device, arrived, role, can_weigh):
    client, _ = auth_client(role)
    assert client.get(URL).status_code == 200
    status = gross(client, arrived, device, weight=24000, notes="Display not working").status_code
    assert (status == 403) is (not can_weigh)


def test_accepted_delivery_no_longer_blocks_the_vehicle_or_season(operator, auth_client, device, arrived, season):
    _completed(operator, arrived, device)
    manager, _ = auth_client("FACTORY_MANAGER")
    assert manager.post(f"/api/v1/seasons/{season.pk}/close/", {}, format="json").status_code == 200
    assert CaneDelivery.objects.get(pk=arrived.pk).status == "ACCEPTED"
    assert Weighment.objects.get(delivery=arrived).status == WeighmentStatus.COMPLETED
