"""Weighbridge devices, agent keys and what the local agent sends."""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.weighbridge.models import DeviceLog, DeviceLogEvent, DeviceReading, WeighbridgeDevice
from apps.weighbridge.services import devices as device_service

pytestmark = pytest.mark.django_db
URL = "/api/v1/weighbridge/devices/"
AGENT = "/api/v1/weighbridge/agent/"

SERIAL = {
    "code": "WB-2",
    "name": "Second weighbridge",
    "connection_type": "SERIAL",
    "connection_settings": {"port": "COM3", "baudrate": 9600, "bytesize": 8, "parity": "N", "stopbits": 1},
    "capacity_kg": "80000",
    "min_weight_kg": "200",
}


def test_manager_adds_a_simulator_and_issues_a_key(auth_client):
    client, _ = auth_client("FACTORY_MANAGER")
    r = client.post(
        URL, {"code": "wb-9", "name": "Test", "connection_type": "SIMULATOR", "capacity_kg": "60000"}, format="json"
    )
    assert r.status_code == 201, r.content
    device = r.json()["data"]
    assert device["code"] == "WB-9" and device["connection"] == "NEVER" and device["has_key"] is False

    r = client.post(f"{URL}{device['id']}/issue-key/")
    key = r.json()["data"]["key"]
    assert key.startswith("wbk_") and r["Cache-Control"] == "no-store"
    stored = WeighbridgeDevice.objects.get(pk=device["id"])
    assert stored.api_key_hash and key not in stored.api_key_hash  # only a hash is kept
    assert DeviceLog.objects.filter(device=stored, event=DeviceLogEvent.KEY_ISSUED).exists()


def test_a_real_device_needs_its_protocol_before_it_can_be_active(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    r = client.post(URL, SERIAL, format="json")
    assert r.status_code == 400 and "parser_settings" in r.json()["error"]["fields"]
    # Saved inactive until the frame format from the indicator's manual is known.
    assert client.post(URL, {**SERIAL, "is_active": False}, format="json").status_code == 201
    bad = {**SERIAL, "code": "WB-3", "parser_settings": {"pattern": "(?P<w>\\d+"}}
    assert client.post(URL, bad, format="json").status_code == 400
    no_group = {**SERIAL, "code": "WB-3", "parser_settings": {"pattern": "(\\d+)"}}
    assert "named group" in client.post(URL, no_group, format="json").json()["error"]["message"]
    good = {**SERIAL, "code": "WB-3", "parser_settings": {"pattern": "(?P<weight>[+-]?\\d+)kg", "unit": "kg"}}
    r = client.post(URL, good, format="json")
    assert r.status_code == 201 and r.json()["data"]["parser_settings"]["unit"] == "KG"


def test_connection_settings_are_checked_per_type(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    tcp = {
        **SERIAL,
        "code": "WB-4",
        "connection_type": "TCP",
        "connection_settings": {"host": "10.1.1.5"},
        "is_active": False,
    }
    assert client.post(URL, tcp, format="json").status_code == 400
    tcp["connection_settings"]["port"] = 4001
    r = client.post(URL, tcp, format="json")
    assert r.json()["data"]["connection_settings"] == {"host": "10.1.1.5", "port": 4001}
    serial = {**SERIAL, "code": "WB-5", "connection_settings": {"port": "COM1", "baudrate": 1234}, "is_active": False}
    assert client.post(URL, serial, format="json").status_code == 400


def test_new_key_replaces_the_old_one(api, admin, device, device_key):
    api.credentials(HTTP_AUTHORIZATION=f"Device {device_key}")
    assert api.get(f"{AGENT}config/").status_code == 200
    device_service.issue_key(admin, device)
    assert api.get(f"{AGENT}config/").status_code == 401


def test_agent_endpoints_refuse_users_and_bad_keys(api, auth_client):
    staff, _ = auth_client("SUPER_ADMIN")
    assert staff.get(f"{AGENT}config/").status_code in (401, 403)
    api.credentials(HTTP_AUTHORIZATION="Device wbk_not-a-real-key")
    assert api.get(f"{AGENT}config/").status_code == 401


def test_config_has_no_secrets(agent, device):
    data = agent.get(f"{AGENT}config/").json()["data"]
    assert data["code"] == "WB-1" and data["connection_type"] == "SIMULATOR"
    assert not any("key" in k for k in data)


def test_readings_are_stored_once_and_checked(agent, device):
    rid = str(uuid.uuid4())
    batch = {
        "readings": [
            {"reading_id": rid, "weight_kg": "24510", "is_stable": True, "raw_frame": "ST,GS,24510kg"},
            {"reading_id": str(uuid.uuid4()), "weight_kg": "75000", "is_stable": True},
            {"reading_id": str(uuid.uuid4()), "weight_kg": "-20", "is_stable": True},
        ]
    }
    r = agent.post(f"{AGENT}readings/", batch, format="json")
    assert r.json()["data"] == {"stored": 3, "duplicates": 0, "invalid": 2}
    # The agent resends its queue after a network drop: nothing is stored twice.
    r = agent.post(f"{AGENT}readings/", {"readings": batch["readings"][:1]}, format="json")
    assert r.json()["data"] == {"stored": 0, "duplicates": 1, "invalid": 0}
    over = DeviceReading.objects.get(weight_kg=75000)
    assert not over.is_valid and not over.is_stable and "capacity" in over.invalid_reason
    assert DeviceReading.objects.get(reading_id=rid).raw_frame == "ST,GS,24510kg"
    assert DeviceLog.objects.filter(event=DeviceLogEvent.READING_REJECTED).exists()
    # More rejections within a minute update the same entry instead of adding new ones.
    agent.post(f"{AGENT}readings/", {"readings": [{"reading_id": str(uuid.uuid4()), "weight_kg": "-5"}]}, format="json")
    entries = DeviceLog.objects.filter(event=DeviceLogEvent.READING_REJECTED)
    assert entries.count() == 1 and entries.get().details["count"] == 3


def test_heartbeat_and_live_reading(agent, auth_client, device, send_reading):
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    live = client.get(f"{URL}{device.pk}/live/").json()["data"]
    assert live["connection"] == "NEVER" and live["reading"] is None

    agent.post(f"{AGENT}heartbeat/", {"status": "CONNECTED", "version": "1.0.0"}, format="json")
    rid = send_reading(24500)
    live = client.get(f"{URL}{device.pk}/live/").json()["data"]
    assert live["connection"] == "ONLINE"
    assert live["reading"]["reading_id"] == rid and live["reading"]["is_stable"] is True
    assert DeviceLog.objects.filter(device=device, event=DeviceLogEvent.CONNECTED).count() == 1

    # Old readings are not shown as live; a silent agent shows as offline.
    DeviceReading.objects.update(received_at=timezone.now() - timedelta(minutes=5))
    WeighbridgeDevice.objects.update(last_seen_at=timezone.now() - timedelta(minutes=5))
    live = client.get(f"{URL}{device.pk}/live/").json()["data"]
    assert live["reading"] is None and live["connection"] == "OFFLINE"


def test_agent_events_are_logged(agent, device):
    events = [{"event": "DISCONNECTED", "message": "COM3 unplugged"}, {"event": "KEY_ISSUED", "message": "spoof"}]
    r = agent.post(f"{AGENT}events/", {"events": events}, format="json")
    assert r.json()["data"] == {"recorded": 1}  # agents cannot write staff-only events
    assert DeviceLog.objects.filter(device=device, event="DISCONNECTED", message="COM3 unplugged").exists()


def test_calibration_records(auth_client, device):
    client, _ = auth_client("FACTORY_MANAGER")
    today = timezone.localdate()
    payload = {
        "calibrated_on": str(today - timedelta(days=10)),
        "valid_until": str(today + timedelta(days=355)),
        "certificate_number": "LM/2026/118",
    }
    r = client.post(f"{URL}{device.pk}/calibrations/", payload, format="json")
    assert r.status_code == 201
    assert client.get(f"{URL}{device.pk}/").json()["data"]["calibration"]["state"] == "VALID"
    bad = {**payload, "valid_until": str(today - timedelta(days=20))}
    assert client.post(f"{URL}{device.pk}/calibrations/", bad, format="json").status_code == 400


@pytest.mark.parametrize(
    ("role", "can_view", "can_manage"),
    [
        ("SUPER_ADMIN", True, True),
        ("FACTORY_MANAGER", True, True),
        ("WEIGHBRIDGE_OPERATOR", True, False),
        ("REGISTRATION_OFFICER", True, False),
        ("ACCOUNTS_MANAGER", True, False),
        ("ACCOUNTANT", True, False),
    ],
)
def test_device_permissions(auth_client, device, role, can_view, can_manage):
    client, _ = auth_client(role)
    assert (client.get(URL).status_code == 200) is can_view
    assert (client.post(f"{URL}{device.pk}/issue-key/").status_code != 403) is can_manage
    assert (client.patch(f"{URL}{device.pk}/", {"name": "Renamed"}, format="json").status_code != 403) is can_manage
