"""Who can do what, and farmer-to-farmer isolation."""

import pytest
from rest_framework.test import APIClient

from apps.farmers.models import RegistrationSource
from conftest import login

from .conftest import upload

pytestmark = pytest.mark.django_db
BASE = "/api/v1/farmers/"


def farmer_client(farmer):
    """Sign the farmer in with a password (set directly for the test)."""
    user = farmer.user
    user.set_password("Sugar#2026cane")
    user.save()
    client = APIClient(REMOTE_ADDR="10.0.0.7")
    login(client, user)
    return client


@pytest.mark.parametrize(
    ("role", "allowed"),
    [
        ("SUPER_ADMIN", {"view", "create", "verify", "approve", "reveal", "export", "import"}),
        ("FACTORY_MANAGER", {"view", "approve", "reveal", "export"}),
        ("REGISTRATION_OFFICER", {"view", "create", "verify", "import"}),
        ("ACCOUNTS_MANAGER", {"view", "reveal", "export"}),
        ("ACCOUNTANT", {"view", "reveal"}),
        ("WEIGHBRIDGE_OPERATOR", {"view"}),
    ],
)
def test_role_permission_matrix(auth_client, make_farmer, village, role, allowed):
    farmer = make_farmer()
    client, _ = auth_client(role)
    checks = {
        "view": lambda: client.get(f"{BASE}{farmer.pk}/"),
        "create": lambda: client.post(BASE, {}, format="json"),  # 400 (validation) means the action is allowed
        "verify": lambda: client.post(f"{BASE}{farmer.pk}/verify/", {}, format="json"),  # 409 = allowed but not ready
        "approve": lambda: client.post(f"{BASE}{farmer.pk}/approve/", {}, format="json"),  # 409 = allowed, wrong status
        "reveal": lambda: client.post(f"{BASE}{farmer.pk}/bank-account/reveal/"),
        "export": lambda: client.get(f"{BASE}export/"),
        "import": lambda: client.get(f"{BASE}import/template/"),
    }
    for name, call in checks.items():
        status = call().status_code
        if name in allowed:
            assert status != 403, (role, name)
        else:
            assert status == 403, (role, name, status)


def test_farmers_and_anonymous_users_cannot_use_staff_apis(api, make_farmer):
    farmer = make_farmer(approve_now=True)
    client = farmer_client(farmer)
    assert client.get(BASE).status_code == 403
    assert client.get(f"{BASE}{farmer.pk}/").status_code == 403
    assert client.get("/api/v1/farmer-documents/").status_code == 403
    assert api.get(BASE).status_code == 401


def test_farmer_sees_only_their_own_record(make_farmer):
    mine = make_farmer(approve_now=True, uploads={"ID_PROOF": upload()})
    theirs = make_farmer(approve_now=True, uploads={"ID_PROOF": upload()})
    client = farmer_client(mine)

    profile = client.get("/api/v1/farmer/me/").json()["data"]
    assert profile["farmer_code"] == mine.farmer_code
    assert profile["bank_account"]["account_number_masked"].startswith("XXXXXX")
    assert "verified_by_name" not in profile["bank_account"]
    assert "possible_duplicate_ids" not in profile and "requirements" not in profile

    my_doc = mine.documents.get()
    their_doc = theirs.documents.get()
    assert client.get(f"/api/v1/farmer/me/documents/{my_doc.pk}/file/").status_code == 200
    # Another farmer's document id simply does not exist for this farmer.
    assert client.get(f"/api/v1/farmer/me/documents/{their_doc.pk}/file/").status_code == 404
    assert [d["id"] for d in client.get("/api/v1/farmer/me/documents/").json()["data"]] == [my_doc.pk]


def test_farmer_can_edit_only_their_email(make_farmer):
    """Address, name and other verified details change only through a profile change request (Phase 6)."""
    farmer = make_farmer(approve_now=True)
    client = farmer_client(farmer)
    r = client.patch(
        "/api/v1/farmer/me/",
        {
            "email": "Ganesh@Example.com",
            "address_line": "Plot 4, New Colony",
            "full_name": "Someone Else",
            "village": 999,
        },
        format="json",
    )
    assert r.status_code == 200
    farmer.refresh_from_db()
    assert farmer.email == "ganesh@example.com"
    assert farmer.address_line != "Plot 4, New Colony" and farmer.full_name != "Someone Else"


def test_farmer_can_upload_a_replacement_document(make_farmer):
    farmer = make_farmer(approve_now=True)
    client = farmer_client(farmer)
    r = client.post("/api/v1/farmer/me/documents/", {"doc_type": "PHOTO", "file": upload("me.jpg")}, format="multipart")
    assert r.status_code == 201 and r.json()["data"]["status"] == "PENDING"


def test_staff_cannot_use_the_farmer_portal(auth_client):
    client, _ = auth_client("SUPER_ADMIN")
    assert client.get("/api/v1/farmer/me/").status_code == 403


def test_locations_management_needs_permission(auth_client, village):
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert (
        officer.post(
            "/api/v1/locations/villages/", {"taluka": village.taluka_id, "name": "Shiye"}, format="json"
        ).status_code
        == 403
    )
    manager, _ = auth_client("FACTORY_MANAGER")
    r = manager.post(
        "/api/v1/locations/villages/",
        {"taluka": village.taluka_id, "name": "Shiye", "pincode": "416122"},
        format="json",
    )
    assert r.status_code == 201
    r = manager.post("/api/v1/locations/villages/", {"taluka": village.taluka_id, "name": "shiye"}, format="json")
    assert r.status_code == 409  # same name, different case
    assert (
        manager.post(
            "/api/v1/locations/villages/", {"taluka": village.taluka_id, "name": "X", "pincode": "12"}, format="json"
        ).status_code
        == 400
    )
    r = manager.patch(f"/api/v1/locations/villages/{village.pk}/", {"is_active": False}, format="json")
    assert r.status_code == 200
    public = APIClient().get(f"/api/v1/locations/villages/?taluka={village.taluka_id}").json()["data"]
    assert village.pk not in [v["id"] for v in public]


def test_self_registered_farmer_without_account_has_no_portal(make_farmer):
    farmer = make_farmer(source=RegistrationSource.SELF)
    assert farmer.user is None
