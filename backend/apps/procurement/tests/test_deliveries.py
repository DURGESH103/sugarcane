"""Cane deliveries: registration, duplicate prevention, arrival, rejection, cancellation and receipts."""

import datetime as dt
import uuid

import pytest
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog
from apps.core.exceptions import ServiceError
from apps.land.models import CropStatus
from apps.procurement.models import CaneDelivery, DeliveryStatus, WeighmentStatus
from apps.procurement.services import deliveries as delivery_service

pytestmark = pytest.mark.django_db
URL = "/api/v1/deliveries/"


@pytest.fixture
def operator(auth_client):
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    return client


def _create(client, farmer, **extra):
    payload = {"farmer": farmer.pk, **extra}
    return client.post(URL, payload, format="json")


def test_operator_registers_a_delivery_from_a_crop(operator, season, farmer, crop, vehicle):
    r = _create(operator, farmer, crop=crop.pk, vehicle=vehicle.pk, slip_number=" s-101 ", driver_name=" Ram  Lal ")
    assert r.status_code == 201, r.content
    data = r.json()["data"]
    assert data["delivery_number"] == "DL-2627-000001"
    assert data["season"]["id"] == season.pk
    assert data["variety"]["id"] == crop.variety_id  # taken from the crop
    assert data["transporter"]["id"] == vehicle.transporter_id  # taken from the vehicle
    assert data["slip_number"] == "S-101" and data["driver_name"] == "Ram Lal"
    assert data["status"] == "REGISTERED" and data["weighment_status"] == "PENDING"
    assert data["delivery_date"] == timezone.localdate().isoformat()
    assert [e["event"] for e in data["events"]] == ["CREATED"]
    assert AuditLog.objects.filter(action=AuditAction.DELIVERY_CREATED, entity_id=str(data["id"])).exists()


def test_variety_is_required_without_a_crop(operator, season, farmer, variety):
    r = _create(operator, farmer)
    assert r.status_code == 400 and "variety" in r.json()["error"]["fields"]
    assert _create(operator, farmer, variety=variety.pk).status_code == 201


@pytest.mark.parametrize("make_status", ["pending", "suspended", "rejected"])
def test_only_approved_farmers_can_supply(operator, season, variety, make_farmer, admin, make_status):
    from apps.farmers.services import lifecycle

    if make_status == "pending":
        farmer = make_farmer()
    elif make_status == "suspended":
        farmer = make_farmer(approve_now=True)
        lifecycle.suspend(admin, farmer, "Dues outstanding")
    else:
        farmer = make_farmer()
        lifecycle.reject(admin, farmer, "Duplicate registration")
    r = _create(operator, farmer, variety=variety.pk)
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "farmer_not_approved"
    assert not CaneDelivery.objects.exists()


def test_deliveries_need_an_active_season(operator, farmer, variety):
    r = _create(operator, farmer, variety=variety.pk)
    assert r.status_code == 409 and r.json()["error"]["code"] == "season_not_active"


def test_crop_must_match_farmer_season_and_variety(operator, season, farmer, crop, make_farmer, make_land, make_crop,
                                                   admin):  # fmt: skip
    from apps.land.services import masters

    other_farmer = make_farmer(approve_now=True)
    other_crop = make_crop(make_land(other_farmer, survey="5"))
    assert _create(operator, farmer, crop=other_crop.pk).status_code == 400

    other_variety = masters.save_variety(admin, {"code": "CoS 8436"})
    r = _create(operator, farmer, crop=crop.pk, variety=other_variety.pk)
    assert r.status_code == 400 and "variety" in r.json()["error"]["fields"]

    from apps.land.services import crops as crop_service

    crop_service.complete_harvest(admin, crop)
    r = _create(operator, farmer, crop=crop.pk)
    assert r.status_code == 409 and r.json()["error"]["code"] == "crop_closed"


# --------------------------------------------------------------------------- duplicates
def test_resubmitting_the_same_form_returns_the_first_delivery(operator, season, farmer, variety):
    request_id = str(uuid.uuid4())
    first = _create(operator, farmer, variety=variety.pk, client_request_id=request_id)
    again = _create(operator, farmer, variety=variety.pk, client_request_id=request_id)
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["data"]["id"] == again.json()["data"]["id"]
    assert CaneDelivery.objects.count() == 1


def test_another_user_cannot_reuse_a_request_id(operator, auth_client, season, farmer, variety):
    request_id = str(uuid.uuid4())
    assert _create(operator, farmer, variety=variety.pk, client_request_id=request_id).status_code == 201
    other, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = _create(other, farmer, variety=variety.pk, client_request_id=request_id)
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_request"


def test_slip_numbers_are_unique_within_a_season(operator, season, farmer, variety):
    assert _create(operator, farmer, variety=variety.pk, slip_number="A-77").status_code == 201
    r = _create(operator, farmer, variety=variety.pk, slip_number="a-77")
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_slip"
    assert _create(operator, farmer, variety=variety.pk, slip_number="").status_code == 201
    assert _create(operator, farmer, variety=variety.pk).status_code == 201  # blank slips never clash


def test_a_vehicle_carries_one_open_delivery_at_a_time(operator, season, farmer, variety, vehicle, admin):
    first = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).json()["data"]
    r = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk)
    assert r.status_code == 409 and r.json()["error"]["code"] == "vehicle_busy"
    assert first["delivery_number"] in r.json()["error"]["message"]

    delivery_service.cancel_delivery(admin, CaneDelivery.objects.get(pk=first["id"]), "Wrong farmer chosen")
    assert _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).status_code == 201


# --------------------------------------------------------------------------- arrival
def test_record_arrival_moves_the_crop_into_harvest(operator, season, farmer, crop, vehicle):
    delivery = _create(operator, farmer, crop=crop.pk).json()["data"]
    r = operator.post(f"{URL}{delivery['id']}/arrive/", {}, format="json")
    assert r.status_code == 400 and "vehicle" in r.json()["error"]["fields"]

    r = operator.post(f"{URL}{delivery['id']}/assign-vehicle/", {"vehicle": vehicle.pk, "driver_name": "Mohan"},
                      format="json")  # fmt: skip
    assert r.status_code == 200 and r.json()["data"]["vehicle"]["id"] == vehicle.pk

    r = operator.post(f"{URL}{delivery['id']}/arrive/", {}, format="json")
    assert r.status_code == 200, r.content
    data = r.json()["data"]
    assert data["status"] == "ARRIVED" and data["arrived_at"]
    assert data["arrival_recorded_by_name"]
    assert [e["event"] for e in data["events"]] == ["CREATED", "VEHICLE_ASSIGNED", "ARRIVED"]
    crop.refresh_from_db()
    assert crop.status == CropStatus.HARVESTING and crop.harvest_started_on == timezone.localdate()
    assert operator.post(f"{URL}{delivery['id']}/arrive/", {}, format="json").status_code == 409


def test_register_and_arrive_in_one_step(operator, season, farmer, variety, vehicle):
    r = _create(operator, farmer, variety=variety.pk, record_arrival=True)
    assert r.status_code == 400 and "vehicle" in r.json()["error"]["fields"]
    r = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk, record_arrival=True)
    assert r.status_code == 201 and r.json()["data"]["status"] == "ARRIVED"


def test_arrival_time_cannot_be_in_the_future_or_before_the_season(operator, season, farmer, variety, vehicle):
    delivery = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).json()["data"]
    future = (timezone.now() + dt.timedelta(hours=2)).isoformat()
    assert operator.post(f"{URL}{delivery['id']}/arrive/", {"arrived_at": future}, format="json").status_code == 400
    early = (timezone.now() - dt.timedelta(days=400)).isoformat()
    assert operator.post(f"{URL}{delivery['id']}/arrive/", {"arrived_at": early}, format="json").status_code == 400
    earlier_today = (timezone.now() - dt.timedelta(minutes=30)).isoformat()
    r = operator.post(f"{URL}{delivery['id']}/arrive/", {"arrived_at": earlier_today}, format="json")
    assert r.status_code == 200


def test_arrival_is_refused_if_the_farmer_was_suspended_meanwhile(operator, season, farmer, variety, vehicle, admin):
    from apps.farmers.services import lifecycle

    delivery = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).json()["data"]
    lifecycle.suspend(admin, farmer, "Bank details under review")
    r = operator.post(f"{URL}{delivery['id']}/arrive/", {}, format="json")
    assert r.status_code == 409 and "Bank details under review" in r.json()["error"]["message"]


# --------------------------------------------------------------------------- closing
def test_reject_only_after_arrival_and_frees_the_vehicle(operator, season, farmer, variety, vehicle):
    delivery = _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).json()["data"]
    assert operator.post(f"{URL}{delivery['id']}/reject/", {"reason": "Cane is dry"}, format="json").status_code == 409
    operator.post(f"{URL}{delivery['id']}/arrive/", {}, format="json")
    assert operator.post(f"{URL}{delivery['id']}/reject/", {"reason": "dry"}, format="json").status_code == 400
    r = operator.post(f"{URL}{delivery['id']}/reject/", {"reason": "Cane is dry and old"}, format="json")
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["status"] == "REJECTED" and data["weighment_status"] == "NOT_REQUIRED"
    assert data["status_reason"] == "Cane is dry and old"
    assert _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk).status_code == 201


def test_cancel_needs_the_cancel_permission(operator, auth_client, season, farmer, variety):
    delivery = _create(operator, farmer, variety=variety.pk).json()["data"]
    assert operator.post(f"{URL}{delivery['id']}/cancel/", {"reason": "Mistake"}, format="json").status_code == 403
    manager, _ = auth_client("FACTORY_MANAGER")
    r = manager.post(f"{URL}{delivery['id']}/cancel/", {"reason": "Entered for the wrong farmer"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "CANCELLED"
    assert manager.post(f"{URL}{delivery['id']}/cancel/", {"reason": "again please"}, format="json").status_code == 409


def test_closed_deliveries_cannot_change(operator, admin, season, farmer, variety):
    delivery = CaneDelivery.objects.get(pk=_create(operator, farmer, variety=variety.pk).json()["data"]["id"])
    delivery_service.cancel_delivery(admin, delivery, "Wrong entry made")
    assert operator.patch(f"{URL}{delivery.pk}/", {"remarks": "x"}, format="json").status_code == 409


def test_weighment_started_locks_the_delivery(operator, admin, season, farmer, variety, vehicle):
    """Phase 4 will set the weighment status; once it moves, gate actions stop."""
    delivery = CaneDelivery.objects.get(
        pk=_create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk, record_arrival=True).json()["data"]["id"]
    )
    CaneDelivery.objects.filter(pk=delivery.pk).update(weighment_status=WeighmentStatus.IN_PROGRESS)
    assert operator.post(f"{URL}{delivery.pk}/reject/", {"reason": "Cane is dry"}, format="json").status_code == 409
    assert operator.patch(f"{URL}{delivery.pk}/", {"slip_number": "Z9"}, format="json").status_code == 409
    with pytest.raises(ServiceError):
        delivery_service.cancel_delivery(admin, delivery, "Changed my mind here")


def test_season_cannot_close_while_deliveries_are_open(auth_client, operator, season, farmer, variety):
    _create(operator, farmer, variety=variety.pk)
    manager, _ = auth_client("FACTORY_MANAGER")
    r = manager.post(f"/api/v1/seasons/{season.pk}/close/", {}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "open_deliveries"


# --------------------------------------------------------------------------- edits and receipts
def test_edit_details_and_slip_uniqueness(operator, season, farmer, variety):
    a = _create(operator, farmer, variety=variety.pk, slip_number="100").json()["data"]
    b = _create(operator, farmer, variety=variety.pk).json()["data"]
    r = operator.patch(f"{URL}{b['id']}/", {"slip_number": "100"}, format="json")
    assert r.status_code == 409
    r = operator.patch(f"{URL}{b['id']}/", {"slip_number": "101", "driver_mobile": "9876501234"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["slip_number"] == "101"
    assert [e["event"] for e in r.json()["data"]["events"]] == ["CREATED", "UPDATED"]
    r = operator.patch(f"{URL}{a['id']}/", {"driver_mobile": "12345"}, format="json")
    assert r.status_code == 400


def test_receipt_copies_are_counted(operator, season, farmer, variety, settings):
    settings.FACTORY_NAME = "Test Sugar Mills"
    delivery = _create(operator, farmer, variety=variety.pk).json()["data"]
    first = operator.post(f"{URL}{delivery['id']}/receipt/").json()["data"]
    second = operator.post(f"{URL}{delivery['id']}/receipt/").json()["data"]
    assert (first["copy_number"], second["copy_number"]) == (1, 2)
    assert first["factory_name"] == "Test Sugar Mills"
    assert second["delivery"]["delivery_number"] == delivery["delivery_number"]


def test_deliveries_are_never_deleted(operator, season, farmer, variety):
    delivery = _create(operator, farmer, variety=variety.pk).json()["data"]
    assert operator.delete(f"{URL}{delivery['id']}/").status_code in (403, 405)
    assert CaneDelivery.objects.filter(pk=delivery["id"]).exists()


# --------------------------------------------------------------------------- lists and permissions
def test_list_search_and_filters(operator, season, farmer, variety, make_vehicle, make_farmer):
    truck = make_vehicle(number="BR06GA4321", vehicle_type="TRUCK")
    _create(operator, farmer, variety=variety.pk, vehicle=truck.pk, record_arrival=True)
    _create(operator, make_farmer(approve_now=True, full_name="Sita Devi"), variety=variety.pk, slip_number="Q-1")
    assert operator.get(URL).json()["meta"]["pagination"]["total"] == 2
    assert operator.get(URL, {"search": "br 06 ga"}).json()["meta"]["pagination"]["total"] == 1
    assert operator.get(URL, {"search": "sita"}).json()["meta"]["pagination"]["total"] == 1
    assert operator.get(URL, {"search": "Q-1"}).json()["meta"]["pagination"]["total"] == 1
    assert operator.get(URL, {"status": "ARRIVED"}).json()["meta"]["pagination"]["total"] == 1
    today = timezone.localdate().isoformat()
    assert operator.get(URL, {"date_from": today, "date_to": today}).json()["meta"]["pagination"]["total"] == 2


@pytest.mark.parametrize(
    ("role", "allowed"),
    [
        ("SUPER_ADMIN", {"view", "create", "update", "cancel", "export"}),
        ("FACTORY_MANAGER", {"view", "cancel", "export"}),
        ("REGISTRATION_OFFICER", {"view"}),
        ("WEIGHBRIDGE_OPERATOR", {"view", "create", "update"}),
        ("ACCOUNTS_MANAGER", {"view", "export"}),
        ("ACCOUNTANT", {"view"}),
    ],
)
def test_role_permission_matrix(auth_client, admin, season, farmer, variety, role, allowed):
    delivery, _ = delivery_service.create_delivery(admin, {"farmer": farmer, "variety": variety})
    client, _ = auth_client(role)
    checks = {
        "view": lambda: client.get(f"{URL}{delivery.pk}/"),
        "create": lambda: client.post(URL, {}, format="json"),  # 400 = allowed
        "update": lambda: client.patch(f"{URL}{delivery.pk}/", {"remarks": "ok"}, format="json"),
        "cancel": lambda: client.post(f"{URL}{delivery.pk}/cancel/", {}, format="json"),  # 400 = allowed
        "export": lambda: client.get(f"{URL}export/"),
    }
    for name, call in checks.items():
        status = call().status_code
        assert (status == 403) is (name not in allowed), (role, name, status)


def test_farmers_see_only_their_own_deliveries(admin, season, farmer, make_farmer, variety):
    from apps.farmers.tests.test_access import farmer_client

    mine, _ = delivery_service.create_delivery(admin, {"farmer": farmer, "variety": variety, "slip_number": "M1"})
    cancelled, _ = delivery_service.create_delivery(admin, {"farmer": farmer, "variety": variety})
    delivery_service.cancel_delivery(admin, cancelled, "Entered twice by mistake")
    delivery_service.create_delivery(admin, {"farmer": make_farmer(approve_now=True), "variety": variety})
    client = farmer_client(farmer)
    assert client.get(URL).status_code == 403
    body = client.get("/api/v1/farmer/me/deliveries/").json()
    assert [d["id"] for d in body["data"]] == [mine.pk]
    assert body["meta"]["pagination"]["total"] == 1
    assert "farmer" not in body["data"][0]


def test_summary_counts_today_open_and_season(operator, season, farmer, variety, vehicle, make_vehicle, admin):
    _create(operator, farmer, variety=variety.pk, vehicle=vehicle.pk, record_arrival=True)
    _create(operator, farmer, variety=variety.pk)
    cancelled = _create(operator, farmer, variety=variety.pk).json()["data"]
    delivery_service.cancel_delivery(admin, CaneDelivery.objects.get(pk=cancelled["id"]), "Wrong farmer here")
    summary = operator.get(f"{URL}summary/").json()["data"]
    assert summary["season"]["id"] == season.pk
    assert summary["today"]["by_status"]["ARRIVED"] == 1 and summary["today"]["by_status"]["CANCELLED"] == 1
    assert summary["open"] == {"registered": 1, "at_factory": 1, "registered_without_vehicle": 1}
    assert summary["season_totals"]["deliveries"] == 2  # cancelled ones are left out
    assert len(summary["daily"]) == 14 and summary["daily"][-1]["deliveries"] == 2


def test_delivery_status_values_are_complete():
    assert set(DeliveryStatus.values) == {"REGISTERED", "ARRIVED", "ACCEPTED", "REJECTED", "CANCELLED"}
