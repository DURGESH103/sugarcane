"""Crop registration, harvest status and crop history."""

import datetime as dt

import pytest
from django.utils import timezone

from apps.land.models import CropRegistration
from apps.land.services import crops as crop_service
from apps.land.services import masters

pytestmark = pytest.mark.django_db
URL = "/api/v1/crops/"
TODAY = timezone.localdate


def _payload(land, season, variety, **overrides):
    today = TODAY()
    data = {
        "land": land.pk,
        "season": season.pk,
        "variety": variety.pk,
        "crop_type": "PLANT",
        "planting_date": (today - dt.timedelta(days=120)).isoformat(),
        "planted_area": "1.0",
        "expected_harvest_date": (today + dt.timedelta(days=180)).isoformat(),
    }
    data.update(overrides)
    return data


def test_registering_a_crop_numbers_it_by_season_and_records_history(auth_client, land, season, variety):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(URL, _payload(land, season, variety), format="json")
    assert r.status_code == 201, r.content
    data = r.json()["data"]
    assert data["registration_number"] == "CR-2627-000001"
    assert data["status"] == "REGISTERED" and data["farmer"]["id"] == land.farmer_id
    assert data["planted_area_hectares"] == "1.0000"
    second = client.post(URL, _payload(land, season, variety, planted_area="0.5"), format="json").json()["data"]
    assert second["registration_number"] == "CR-2627-000002"
    history = client.get(f"{URL}{data['id']}/history/").json()["data"]
    assert [h["to_status"] for h in history] == ["REGISTERED"]


def test_planted_area_cannot_exceed_the_free_land_in_a_season(auth_client, land, season, variety, make_season):
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(URL, _payload(land, season, variety, planted_area="2"), format="json").status_code == 201
    r = client.post(URL, _payload(land, season, variety, planted_area="0.6"), format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "area_exceeded"
    assert "0.5" in r.json()["error"]["message"]
    # Another season has the whole plot again.
    nxt = make_season(start=TODAY() + dt.timedelta(days=200), end=TODAY() + dt.timedelta(days=400))
    assert client.post(URL, _payload(land, nxt, variety, planted_area="2.5"), format="json").status_code == 201


def test_dates_are_checked(auth_client, land, season, variety):
    client, _ = auth_client("REGISTRATION_OFFICER")
    future = (TODAY() + dt.timedelta(days=2)).isoformat()
    r = client.post(URL, _payload(land, season, variety, planting_date=future), format="json")
    assert r.status_code == 400 and "planting_date" in r.json()["error"]["fields"]
    r = client.post(
        URL, _payload(land, season, variety, expected_harvest_date=(TODAY() - dt.timedelta(days=200)).isoformat()),
        format="json",
    )  # fmt: skip
    assert r.status_code == 400 and "expected_harvest_date" in r.json()["error"]["fields"]


def test_closed_season_takes_only_past_harvested_crops(auth_client, land, variety, make_season, admin):
    from apps.seasons import services as season_service

    old = make_season(start=TODAY() - dt.timedelta(days=700), end=TODAY() - dt.timedelta(days=500), open_now=True)
    season_service.close_season(admin, old)
    client, _ = auth_client("REGISTRATION_OFFICER")
    planted = (TODAY() - dt.timedelta(days=900)).isoformat()
    expected = (TODAY() - dt.timedelta(days=550)).isoformat()
    payload = _payload(land, old, variety, planting_date=planted, expected_harvest_date=expected)
    r = client.post(URL, payload, format="json")
    assert r.status_code == 400 and "harvest_completed_on" in r.json()["error"]["fields"]

    r = client.post(URL, {**payload, "harvest_completed_on": expected}, format="json")
    assert r.status_code == 201 and r.json()["data"]["status"] == "HARVESTED"
    crop_id = r.json()["data"]["id"]
    # A closed season's crops cannot change any more.
    assert client.patch(f"{URL}{crop_id}/", {"remarks": "edit"}, format="json").status_code == 409


def test_inactive_varieties_and_archived_land_are_refused(auth_client, land, season, variety, admin):
    from apps.land.services import land as land_service

    masters.save_variety(admin, {"is_active": False}, variety)
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(URL, _payload(land, season, variety), format="json").status_code == 400
    masters.save_variety(admin, {"is_active": True}, variety)
    land_service.archive_land(admin, land, "Land sold off")
    assert client.post(URL, _payload(land, season, variety), format="json").status_code == 409


def test_harvest_lifecycle(auth_client, crop):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(f"{URL}{crop.pk}/start-harvest/", {}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "HARVESTING"
    assert r.json()["data"]["harvest_started_on"] == TODAY().isoformat()
    assert client.post(f"{URL}{crop.pk}/start-harvest/", {}, format="json").status_code == 409

    r = client.post(f"{URL}{crop.pk}/complete-harvest/", {"remarks": "All cut"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "HARVESTED"
    assert client.patch(f"{URL}{crop.pk}/", {"remarks": "x"}, format="json").status_code == 409

    assert client.post(f"{URL}{crop.pk}/reopen/", {"reason": "no"}, format="json").status_code == 400
    r = client.post(f"{URL}{crop.pk}/reopen/", {"reason": "Part of the field still standing"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "HARVESTING"
    assert r.json()["data"]["harvest_completed_on"] is None
    statuses = [h["to_status"] for h in client.get(f"{URL}{crop.pk}/history/").json()["data"]]
    assert statuses == ["REGISTERED", "HARVESTING", "HARVESTED", "HARVESTING"]


def test_harvest_dates_cannot_be_in_the_future_or_before_planting(auth_client, crop):
    client, _ = auth_client("REGISTRATION_OFFICER")
    tomorrow = (TODAY() + dt.timedelta(days=1)).isoformat()
    assert client.post(f"{URL}{crop.pk}/complete-harvest/", {"date": tomorrow}, format="json").status_code == 400
    before = (crop.planting_date - dt.timedelta(days=1)).isoformat()
    assert client.post(f"{URL}{crop.pk}/start-harvest/", {"date": before}, format="json").status_code == 400


def test_cancel_frees_the_area(auth_client, land, season, variety, crop):
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(URL, _payload(land, season, variety, planted_area="2.5"), format="json").status_code == 409
    r = client.post(f"{URL}{crop.pk}/cancel/", {"reason": "Entered twice"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "CANCELLED"
    assert r.json()["data"]["status_reason"] == "Entered twice"
    assert client.post(URL, _payload(land, season, variety, planted_area="2.5"), format="json").status_code == 201


def test_cancel_requires_a_real_reason(auth_client, crop):
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.post(f"{URL}{crop.pk}/cancel/", {"reason": "no"}, format="json").status_code == 400


def test_editing_rechecks_area(auth_client, land, make_crop):
    first = make_crop(land, area="1.5")
    make_crop(land, area="1")
    client, _ = auth_client("REGISTRATION_OFFICER")
    assert client.patch(f"{URL}{first.pk}/", {"planted_area": "1.6"}, format="json").status_code == 409
    r = client.patch(f"{URL}{first.pk}/", {"planted_area": "1.2", "crop_type": "RATOON"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["crop_type_label"] == "Ratoon"


def test_filters_and_summary(auth_client, land, crop, make_crop, make_land, farmer, admin, season):
    other = make_land(farmer, survey="77", area="4")
    make_crop(other, area="4", crop_type="RATOON")
    crop_service.start_harvest(admin, crop)
    client, _ = auth_client("ACCOUNTANT")
    assert client.get(URL, {"status": "HARVESTING"}).json()["meta"]["pagination"]["total"] == 1
    assert client.get(URL, {"status": "REGISTERED,HARVESTING"}).json()["meta"]["pagination"]["total"] == 2
    assert client.get(URL, {"status": "BOGUS"}).json()["meta"]["pagination"]["total"] == 0
    assert client.get(URL, {"land": other.pk}).json()["meta"]["pagination"]["total"] == 1

    summary = client.get("/api/v1/land/summary/").json()["data"]
    assert summary["season"]["id"] == season.pk
    assert summary["land"]["active_records"] == 2 and summary["land"]["farmers_with_land"] == 1
    assert summary["crops"]["by_status"]["HARVESTING"] == 1 and summary["crops"]["total"] == 2
    assert float(summary["crops"]["planted_hectares"]) == 5.5
    assert summary["crops"]["ratoon"] == 1
    assert summary["by_variety"][0]["crops"] == 2


def test_crops_are_never_deleted(auth_client, crop):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.delete(f"{URL}{crop.pk}/").status_code == 405
    assert CropRegistration.objects.filter(pk=crop.pk).exists()
