"""Vehicles, transporters, delivery reports and exports."""

import csv
import io

import pytest
from openpyxl import load_workbook

from apps.audit.models import AuditAction, AuditLog
from apps.procurement.models import Vehicle
from apps.procurement.services import deliveries as delivery_service

pytestmark = pytest.mark.django_db


# --------------------------------------------------------------------------- fleet
def test_vehicle_numbers_are_normalised_and_unique(auth_client, transporter):
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = client.post(
        "/api/v1/vehicles/",
        {"registration_number": "br 22 ab-1234", "vehicle_type": "TRUCK", "transporter": transporter.pk},
        format="json",
    )
    assert r.status_code == 201, r.content
    assert r.json()["data"]["registration_number"] == "BR22AB1234"
    assert r.json()["data"]["transporter"]["name"] == "Shiv Transport"
    r = client.post("/api/v1/vehicles/", {"registration_number": "BR22AB1234", "vehicle_type": "TRUCK"}, format="json")
    assert r.status_code == 409
    r = client.post("/api/v1/vehicles/", {"registration_number": "B@", "vehicle_type": "TRUCK"}, format="json")
    assert r.status_code == 400 and "registration_number" in r.json()["error"]["fields"]


def test_vehicle_list_shows_open_delivery_and_inactive_filter(auth_client, admin, season, farmer, variety, vehicle):
    delivery, _ = delivery_service.create_delivery(admin, {"farmer": farmer, "variety": variety, "vehicle": vehicle})
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    row = client.get("/api/v1/vehicles/").json()["data"][0]
    assert row["open_delivery_number"] == delivery.delivery_number
    assert client.get("/api/v1/vehicles/", {"busy": "true"}).json()["meta"]["pagination"]["total"] == 1

    r = client.patch(f"/api/v1/vehicles/{vehicle.pk}/", {"is_active": False}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "has_open_deliveries"
    delivery_service.cancel_delivery(admin, delivery, "Vehicle broke down")
    assert client.patch(f"/api/v1/vehicles/{vehicle.pk}/", {"is_active": False}, format="json").status_code == 200
    assert client.get("/api/v1/vehicles/").json()["meta"]["pagination"]["total"] == 0
    assert client.get("/api/v1/vehicles/", {"state": "inactive"}).json()["meta"]["pagination"]["total"] == 1
    # An inactive vehicle can still be opened and reactivated.
    assert client.patch(f"/api/v1/vehicles/{vehicle.pk}/", {"is_active": True}, format="json").status_code == 200


def test_inactive_vehicles_cannot_take_deliveries(auth_client, admin, season, farmer, variety, vehicle):
    from apps.procurement.services import fleet

    fleet.save_vehicle(admin, {"is_active": False}, vehicle)
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = client.post("/api/v1/deliveries/", {"farmer": farmer.pk, "variety": variety.pk, "vehicle": vehicle.pk},
                    format="json")  # fmt: skip
    assert r.status_code == 400 and "vehicle" in r.json()["error"]["fields"]


def test_transporters_mobile_is_unique_among_active_ones(auth_client, transporter):
    client, _ = auth_client("FACTORY_MANAGER")
    r = client.post("/api/v1/transporters/", {"name": "Another", "mobile": transporter.mobile}, format="json")
    assert r.status_code == 409
    r = client.post("/api/v1/transporters/", {"name": "Ganga Carriers"}, format="json")
    assert r.status_code == 201 and r.json()["data"]["mobile"] == ""
    r = client.post("/api/v1/transporters/", {"name": "X", "mobile": "123"}, format="json")
    assert r.status_code == 400


@pytest.mark.parametrize(
    ("role", "can_view", "can_manage"),
    [
        ("SUPER_ADMIN", True, True),
        ("FACTORY_MANAGER", True, True),
        ("REGISTRATION_OFFICER", True, False),
        ("WEIGHBRIDGE_OPERATOR", True, True),
        ("ACCOUNTS_MANAGER", True, False),
        ("ACCOUNTANT", True, False),
    ],
)
def test_fleet_permissions(auth_client, role, can_view, can_manage):
    client, _ = auth_client(role)
    assert (client.get("/api/v1/vehicles/").status_code == 200) is can_view
    status = client.post("/api/v1/transporters/", {"name": f"T {role}"}, format="json").status_code
    assert (status == 201) is can_manage and (status == 403) is (not can_manage)


# --------------------------------------------------------------------------- reports
@pytest.fixture
def three_deliveries(admin, season, farmer, variety, make_farmer, other_village, make_vehicle):
    a, _ = delivery_service.create_delivery(
        admin, {"farmer": farmer, "variety": variety, "vehicle": make_vehicle(), "record_arrival": True}
    )
    other = make_farmer(approve_now=True, village=other_village, full_name="=cmd|' /C calc'!A0")
    b, _ = delivery_service.create_delivery(admin, {"farmer": other, "variety": variety})
    c, _ = delivery_service.create_delivery(admin, {"farmer": other, "variety": variety})
    delivery_service.cancel_delivery(admin, c, "Entered twice by mistake")
    return a, b, c


def test_report_groups_and_totals(auth_client, three_deliveries, village, other_village):
    client, _ = auth_client("ACCOUNTANT")
    data = client.get("/api/v1/deliveries/report/", {"group_by": "village"}).json()["data"]
    rows = {row["label"]: row for row in data["rows"]}
    assert rows[village.name]["deliveries"] == 1 and rows[village.name]["by_status"]["ARRIVED"] == 1
    assert rows[other_village.name]["deliveries"] == 2 and rows[other_village.name]["by_status"]["CANCELLED"] == 1
    assert data["totals"]["deliveries"] == 3 and data["totals"]["farmers"] == 2

    by_status = client.get("/api/v1/deliveries/report/", {"group_by": "status", "status": "ARRIVED,REGISTERED"})
    labels = [row["label"] for row in by_status.json()["data"]["rows"]]
    assert sorted(labels) == ["Arrived at factory", "Registered"]
    assert client.get("/api/v1/deliveries/report/", {"group_by": "nonsense"}).status_code == 400


def test_exports_are_audited_and_safe_from_formula_injection(auth_client, three_deliveries):
    client, _ = auth_client("ACCOUNTS_MANAGER")
    r = client.get("/api/v1/deliveries/export/", {"file_format": "csv"})
    assert r.status_code == 200 and r["Content-Type"].startswith("text/csv")
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][0] == "Delivery ID" and len(rows) == 4
    assert any(cell.startswith("'=cmd") for row in rows for cell in row)

    r = client.get("/api/v1/deliveries/report/export/", {"file_format": "xlsx", "group_by": "day"})
    assert r.status_code == 200
    sheet = load_workbook(io.BytesIO(r.content)).active
    values = [[c.value for c in row] for row in sheet.iter_rows()]
    assert values[0][0] == "Day" and values[-1][0] == "Total" and values[-1][1] == 3
    assert AuditLog.objects.filter(action=AuditAction.DELIVERIES_EXPORTED).count() == 2


def test_vehicles_are_never_deleted(auth_client, vehicle):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.delete(f"/api/v1/vehicles/{vehicle.pk}/").status_code == 405
    assert Vehicle.objects.filter(pk=vehicle.pk).exists()
