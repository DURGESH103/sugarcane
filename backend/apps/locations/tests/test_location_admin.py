import pytest

from apps.audit.models import AuditAction, AuditLog
from apps.locations.models import District, Taluka

pytestmark = pytest.mark.django_db
URL = "/api/v1/locations/talukas/"


def test_manager_adds_renames_and_hides_a_taluka(auth_client, api):
    client, manager = auth_client("FACTORY_MANAGER")
    district = District.objects.get(state__code="MH", name="Sangli")
    r = client.post(URL, {"district": district.pk, "name": "  Walwa "}, format="json")
    assert r.status_code == 201 and r.json()["data"]["name"] == "Walwa"
    taluka_id = r.json()["data"]["id"]
    assert client.post(URL, {"district": district.pk, "name": "WALWA"}, format="json").status_code == 409

    r = client.patch(f"{URL}{taluka_id}/", {"name": "Islampur"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["name"] == "Islampur"
    assert AuditLog.objects.filter(action=AuditAction.LOCATION_UPDATED, actor=manager).exists()

    client.patch(f"{URL}{taluka_id}/", {"is_active": False}, format="json")
    assert api.get(f"{URL}?district={district.pk}").json()["data"] == []
    listed = client.get(f"{URL}?district={district.pk}&include_inactive=true").json()["data"]
    assert [t["name"] for t in listed] == ["Islampur"]


def test_taluka_changes_need_permission(auth_client, api):
    district = District.objects.get(state__code="MH", name="Sangli")
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert officer.post(URL, {"district": district.pk, "name": "Miraj"}, format="json").status_code == 403
    assert api.post(URL, {"district": district.pk, "name": "Miraj"}, format="json").status_code == 401
    assert not Taluka.objects.filter(name="Miraj").exists()


def test_village_search_by_name_or_pincode(api, auth_client):
    client, _ = auth_client("FACTORY_MANAGER")
    district = District.objects.get(state__code="MH", name="Satara")
    taluka = client.post(URL, {"district": district.pk, "name": "Karad"}, format="json").json()["data"]
    client.post(
        "/api/v1/locations/villages/", {"taluka": taluka["id"], "name": "Malkapur", "pincode": "415539"}, format="json"
    )
    assert [v["name"] for v in api.get("/api/v1/locations/villages/?search=malk").json()["data"]] == ["Malkapur"]
    assert [v["name"] for v in api.get("/api/v1/locations/villages/?search=415539").json()["data"]] == ["Malkapur"]
    assert api.get(f"/api/v1/locations/villages/?district={district.pk}").json()["data"][0]["taluka_name"] == "Karad"


def test_bihar_districts_are_available(client):
    from apps.locations.models import District, State

    bihar = State.objects.get(code="BR")
    names = set(District.objects.filter(state=bihar).values_list("name", flat=True))
    assert len(names) == 38
    assert {"West Champaran", "East Champaran", "Patna", "Gopalganj"} <= names
    response = client.get("/api/v1/locations/districts/", {"state": bihar.pk})
    assert response.status_code == 200
    assert "West Champaran" in [d["name"] for d in response.json()["data"]]
