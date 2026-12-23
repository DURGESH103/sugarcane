"""Land records, area units and cane varieties."""

from decimal import Decimal

import pytest

from apps.audit.models import AuditAction, AuditLog
from apps.land.models import AreaUnit, LandRecord
from apps.land.services import masters

pytestmark = pytest.mark.django_db
URL = "/api/v1/land/"


def _payload(farmer, village, unit, **overrides):
    data = {
        "farmer": farmer.pk,
        "village": village.pk,
        "survey_number": "  45 / 2a ",
        "khata_number": "112",
        "area": "1.25",
        "area_unit": unit.pk,
        "irrigation_type": "TUBE_WELL",
    }
    data.update(overrides)
    return data


def test_officer_adds_land_and_hectares_are_calculated(auth_client, farmer, village, acre):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(URL, _payload(farmer, village, acre, area="2"), format="json")
    assert r.status_code == 201, r.content
    data = r.json()["data"]
    assert data["survey_number"] == "45 / 2a"
    assert Decimal(data["area_hectares"]) == Decimal("0.8094")
    assert data["location"]["village_name"] == village.name
    assert data["irrigation_type_label"] == "Tube well / borewell"
    assert AuditLog.objects.filter(action=AuditAction.LAND_CREATED, entity_id=str(data["id"])).exists()


def test_same_plot_twice_for_one_farmer_is_refused(auth_client, farmer, village, hectare):
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(URL, _payload(farmer, village, hectare), format="json").status_code == 201
    r = client.post(URL, _payload(farmer, village, hectare, survey_number="45/2A"), format="json")
    assert r.status_code == 409 and "survey_number" in r.json()["error"]["fields"]


def test_same_plot_held_by_another_farmer_is_shown_not_blocked(auth_client, make_farmer, farmer, village, hectare):
    other = make_farmer(approve_now=True)
    client, _ = auth_client("REGISTRATION_OFFICER")
    first = client.post(URL, _payload(other, village, hectare), format="json").json()["data"]
    r = client.post(URL, _payload(farmer, village, hectare), format="json")
    assert r.status_code == 201
    holders = r.json()["data"]["same_plot_elsewhere"]
    assert [h["id"] for h in holders] == [first["id"]]
    assert holders[0]["farmer"]["id"] == other.pk


def test_land_cannot_be_added_for_a_rejected_registration(auth_client, make_farmer, village, hectare):
    from apps.farmers.services import lifecycle

    pending = make_farmer()
    lifecycle.reject(pending.created_by, pending, "Not a member of the society")
    client, _ = auth_client("SUPER_ADMIN")
    r = client.post(URL, _payload(pending, village, hectare), format="json")
    assert r.status_code == 409


def test_land_for_a_pending_farmer_is_allowed(auth_client, make_farmer, village, hectare):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.post(URL, _payload(make_farmer(), village, hectare), format="json").status_code == 201


def test_area_cannot_shrink_below_planted_area(auth_client, land, make_crop):
    make_crop(land, area="2")
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.patch(f"{URL}{land.pk}/", {"area": "1.5"}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "area_exceeded"
    r = client.patch(f"{URL}{land.pk}/", {"area": "3"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["area"] == "3.0000"


def test_unit_and_survey_number_are_fixed_once_crops_exist(auth_client, land, crop, acre):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.patch(f"{URL}{land.pk}/", {"area_unit": acre.pk}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "has_crops"
    r = client.patch(f"{URL}{land.pk}/", {"remarks": "Near canal", "irrigation_type": "CANAL"}, format="json")
    assert r.status_code == 200


def test_archive_needs_a_reason_and_no_open_crop(auth_client, land, crop, admin):
    from apps.land.services import crops as crop_service

    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(f"{URL}{land.pk}/archive/", {"reason": "x"}, format="json").status_code == 400
    r = client.post(f"{URL}{land.pk}/archive/", {"reason": "Land sold"}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "has_open_crops"

    crop_service.complete_harvest(admin, crop)
    r = client.post(f"{URL}{land.pk}/archive/", {"reason": "Land sold"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["is_active"] is False
    assert client.get(URL).json()["meta"]["pagination"]["total"] == 0
    assert client.get(URL, {"state": "archived"}).json()["meta"]["pagination"]["total"] == 1

    r = client.post(f"{URL}{land.pk}/restore/", format="json")
    assert r.status_code == 200 and r.json()["data"]["is_active"] is True


def test_restoring_is_refused_when_the_plot_was_entered_again(auth_client, farmer, make_land, admin):
    from apps.land.services import land as land_service

    old = make_land(farmer, survey="7")
    land_service.archive_land(admin, old, "Entered by mistake")
    make_land(farmer, survey="7")
    client, _ = auth_client("SUPER_ADMIN")
    assert client.post(f"{URL}{old.pk}/restore/", format="json").status_code == 409


def test_search_and_filters(auth_client, farmer, make_land, make_farmer, other_village, make_crop, variety):
    make_land(farmer, survey="900/1")
    other_land = make_land(make_farmer(approve_now=True, full_name="Sita Devi"), survey="12", village=other_village)
    make_crop(other_land)
    client, _ = auth_client("ACCOUNTANT")
    assert client.get(URL, {"search": "900"}).json()["meta"]["pagination"]["total"] == 1
    assert client.get(URL, {"search": "sita"}).json()["meta"]["pagination"]["total"] == 1
    assert client.get(URL, {"village": other_village.pk}).json()["meta"]["pagination"]["total"] == 1
    assert client.get(URL, {"has_open_crop": "true"}).json()["data"][0]["id"] == other_land.pk
    assert client.get(URL, {"variety": variety.pk}).json()["meta"]["pagination"]["total"] == 1


# --------------------------------------------------------------------------- units and varieties
def test_standard_units_are_seeded_and_locked(auth_client, hectare, acre):
    assert hectare.is_system and hectare.hectares_per_unit == 1
    assert acre.hectares_per_unit == Decimal("0.4046856422")
    client, _ = auth_client("SUPER_ADMIN")
    r = client.patch(f"/api/v1/area-units/{acre.pk}/", {"name": "Big acre"}, format="json")
    assert r.status_code == 409


def test_local_unit_without_a_size_keeps_hectares_blank_until_set(auth_client, farmer, make_land, admin):
    client, _ = auth_client("FACTORY_MANAGER")
    r = client.post("/api/v1/area-units/", {"code": "bigha", "name": "Bigha"}, format="json")
    assert r.status_code == 201 and r.json()["data"]["code"] == "BIGHA"
    bigha = AreaUnit.objects.get(code="BIGHA")
    land = make_land(farmer, area="4", unit=bigha)
    assert land.area_hectares is None

    r = client.patch(f"/api/v1/area-units/{bigha.pk}/", {"hectares_per_unit": "0.2529"}, format="json")
    assert r.status_code == 200
    land.refresh_from_db()
    assert land.area_hectares == Decimal("1.0116")


def test_duplicate_variety_codes_are_refused(auth_client, variety):
    client, _ = auth_client("FACTORY_MANAGER")
    r = client.post("/api/v1/cane-varieties/", {"code": "co 0238"}, format="json")
    assert r.status_code == 409
    r = client.post("/api/v1/cane-varieties/", {"code": "CoLk  94184", "name": ""}, format="json")
    assert r.status_code == 201
    assert r.json()["data"] == {**r.json()["data"], "code": "CoLk 94184", "name": "CoLk 94184"}


def test_retired_varieties_are_hidden_from_forms(auth_client, variety, admin):
    masters.save_variety(admin, {"is_active": False}, variety)
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    assert client.get("/api/v1/cane-varieties/").json()["data"] == []
    assert len(client.get("/api/v1/cane-varieties/", {"include_inactive": "true"}).json()["data"]) == 1


# --------------------------------------------------------------------------- permissions
@pytest.mark.parametrize(
    ("role", "can_manage_land", "can_manage_masters"),
    [
        ("SUPER_ADMIN", True, True),
        ("FACTORY_MANAGER", False, True),
        ("REGISTRATION_OFFICER", True, False),
        ("WEIGHBRIDGE_OPERATOR", False, False),
        ("ACCOUNTS_MANAGER", False, False),
        ("ACCOUNTANT", False, False),
    ],
)
def test_role_permissions(auth_client, land, role, can_manage_land, can_manage_masters):
    client, _ = auth_client(role)
    assert client.get(URL).status_code == 200
    assert client.get(f"{URL}{land.pk}/").status_code == 200
    assert client.get("/api/v1/crops/").status_code == 200
    status = client.patch(f"{URL}{land.pk}/", {"remarks": "checked"}, format="json").status_code
    assert (status == 403) is (not can_manage_land)
    status = client.post("/api/v1/cane-varieties/", {"code": f"X {role}"}, format="json").status_code
    assert (status == 403) is (not can_manage_masters)


def test_farmer_sees_only_their_own_land(make_farmer, farmer, make_land, make_crop):
    from apps.farmers.tests.test_access import farmer_client

    mine = make_land(farmer, survey="1")
    make_crop(mine)
    make_land(make_farmer(approve_now=True), survey="2")
    client = farmer_client(farmer)
    assert client.get(URL).status_code == 403
    data = client.get("/api/v1/farmer/me/land/").json()["data"]
    assert [row["id"] for row in data] == [mine.pk]
    assert data[0]["crops"][0]["status"] == "REGISTERED"
    assert "farmer" not in data[0]


def test_land_is_never_deleted(auth_client, land):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.delete(f"{URL}{land.pk}/").status_code == 405
    assert LandRecord.objects.filter(pk=land.pk).exists()
