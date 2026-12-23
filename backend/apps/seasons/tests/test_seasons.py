"""Factory seasons: dates, one active season, open / close / reopen, permissions."""

import datetime as dt

import pytest
from django.utils import timezone

from apps.land.tests.conftest import admin, make_season, season  # noqa: F401 (fixtures)
from apps.seasons.models import Season, SeasonStatus

pytestmark = pytest.mark.django_db
URL = "/api/v1/seasons/"


def _payload(name="2027-28", code="2728", start="2027-10-01", end="2028-04-30"):
    return {"name": name, "code": code, "start_date": start, "end_date": end}


def test_manager_adds_and_opens_a_season(auth_client):
    client, _ = auth_client("FACTORY_MANAGER")
    r = client.post(URL, _payload(code="2728"), format="json")
    assert r.status_code == 201, r.content
    data = r.json()["data"]
    assert data["status"] == "PLANNED" and data["code"] == "2728"

    r = client.post(f"{URL}{data['id']}/open/", {}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "ACTIVE"
    assert Season.objects.get(pk=data["id"]).active_flag is True


def test_code_is_upper_cased_and_validated(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    r = client.post(URL, _payload(code="ab12"), format="json")
    assert r.status_code == 201 and r.json()["data"]["code"] == "AB12"
    r = client.post(URL, _payload(name="Other", code="A-1", start="2030-01-01", end="2030-02-01"), format="json")
    assert r.status_code == 400 and "code" in r.json()["error"]["fields"]


def test_dates_must_not_overlap_or_run_backwards(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.post(URL, _payload(), format="json").status_code == 201
    r = client.post(URL, _payload(name="Overlap", code="OVR", start="2028-04-01", end="2028-11-30"), format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "overlap"
    r = client.post(URL, _payload(name="Back", code="BACK", start="2031-05-01", end="2031-01-01"), format="json")
    assert r.status_code == 400
    r = client.post(URL, _payload(name="2027-28", code="NEW", start="2035-01-01", end="2035-02-01"), format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate"


def test_only_one_season_can_be_active(auth_client, season, make_season):
    client, _ = auth_client("SUPER_ADMIN")
    today = timezone.localdate()
    planned = make_season(start=today + dt.timedelta(days=300), end=today + dt.timedelta(days=400))
    r = client.post(f"{URL}{planned.pk}/open/", {}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "season_active"

    assert client.post(f"{URL}{season.pk}/close/", {}, format="json").status_code == 200
    assert client.post(f"{URL}{planned.pk}/open/", {}, format="json").status_code == 200


def test_closed_season_is_read_only_until_reopened_with_a_reason(auth_client, season):
    client, _ = auth_client("SUPER_ADMIN")
    client.post(f"{URL}{season.pk}/close/", {}, format="json")
    season.refresh_from_db()
    assert season.status == SeasonStatus.CLOSED and season.active_flag is None and season.closed_at

    r = client.patch(f"{URL}{season.pk}/", {"remarks": "late change"}, format="json")
    assert r.status_code == 409
    r = client.post(f"{URL}{season.pk}/reopen/", {"reason": "no"}, format="json")
    assert r.status_code == 400
    r = client.post(f"{URL}{season.pk}/reopen/", {"reason": "Closed by mistake"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "ACTIVE"


@pytest.mark.parametrize(
    ("role", "can_manage"),
    [
        ("SUPER_ADMIN", True),
        ("FACTORY_MANAGER", True),
        ("REGISTRATION_OFFICER", False),
        ("WEIGHBRIDGE_OPERATOR", False),
        ("ACCOUNTS_MANAGER", False),
        ("ACCOUNTANT", False),
    ],
)
def test_every_staff_role_reads_seasons_but_only_managers_change_them(auth_client, role, can_manage):
    client, _ = auth_client(role)
    assert client.get(URL).status_code == 200
    status = client.post(URL, _payload(), format="json").status_code
    assert (status == 201) is can_manage and (status == 403) is (not can_manage)


def test_farmers_cannot_see_staff_season_api(api, make_user):
    from conftest import login

    farmer_user = make_user("FARMER")
    login(api, farmer_user)
    assert api.get(URL).status_code == 403
