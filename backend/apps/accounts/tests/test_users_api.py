import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.audit.models import AuditAction, AuditLog
from conftest import login

pytestmark = pytest.mark.django_db
URL = "/api/v1/users/"
STAFF = {
    "full_name": "Pooja Gaikwad",
    "role": "REGISTRATION_OFFICER",
    "username": "pooja.g",
    "email": "pooja@example.com",
    "password": "Regist#2026ok",
}


def test_create_staff_user(auth_client):
    admin, actor = auth_client("SUPER_ADMIN")
    r = admin.post(URL, STAFF, format="json")
    assert r.status_code == 201, r.content
    data = r.json()["data"]
    assert data["role"]["code"] == "REGISTRATION_OFFICER"
    assert data["must_change_password"] is True
    assert "password" not in data
    user = User.objects.get(username="pooja.g")
    assert user.created_by == actor
    assert AuditLog.objects.filter(action=AuditAction.USER_CREATED, entity_id=str(user.pk)).exists()
    assert user.notifications.count() == 1


def test_created_staff_must_change_password_on_first_login(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    admin.post(URL, STAFF, format="json")
    client = APIClient()
    r = client.post(
        "/api/v1/auth/login/",
        {"portal": "staff", "identifier": "pooja.g", "password": STAFF["password"]},
        format="json",
    )
    assert r.json()["data"]["user"]["must_change_password"] is True


def test_create_farmer_uses_mobile_as_username(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    r = admin.post(
        URL,
        {"full_name": "Ganesh More", "role": "FARMER", "mobile": "+91 98765 43210", "password": "Farmer#2026ok"},
        format="json",
    )
    assert r.status_code == 201, r.content
    assert r.json()["data"]["username"] == "9876543210"


@pytest.mark.parametrize(
    ("override", "field"),
    [
        ({"username": ""}, "username"),
        ({"username": "1abc"}, "username"),
        ({"email": "", "mobile": ""}, "email"),
        ({"mobile": "12345"}, "mobile"),
        ({"password": "weak"}, "password"),
        ({"role": "NOT_A_ROLE"}, "role"),
        ({"full_name": "A"}, "full_name"),
    ],
)
def test_create_user_validation(auth_client, override, field):
    admin, _ = auth_client("SUPER_ADMIN")
    r = admin.post(URL, {**STAFF, **override}, format="json")
    assert r.status_code == 400
    assert field in r.json()["error"]["fields"], r.json()


def test_farmer_requires_mobile(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    r = admin.post(URL, {"full_name": "No Phone", "role": "FARMER", "password": "Farmer#2026ok"}, format="json")
    assert r.status_code == 400 and "mobile" in r.json()["error"]["fields"]


def test_duplicate_username_email_mobile_rejected(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    make_user("ACCOUNTANT", username="taken", email="taken@example.com", mobile="9876500000")
    for override, field in [
        ({"username": "TAKEN"}, "username"),
        ({"email": "Taken@Example.com"}, "email"),
        ({"mobile": "9876500000"}, "mobile"),
    ]:
        r = admin.post(URL, {**STAFF, **override}, format="json")
        assert r.status_code == 400 and field in r.json()["error"]["fields"], (override, r.json())


def test_list_is_paginated_searchable_and_filterable(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    make_user("ACCOUNTANT", full_name="Zara Accountant")
    make_user("FARMER", full_name="Ramesh Farmer")
    make_user("ACCOUNTANT", full_name="Old Clerk", is_active=False)
    body = admin.get(URL, {"page_size": 2}).json()
    assert body["meta"]["pagination"]["total"] == 4
    assert len(body["data"]) == 2
    assert [u["full_name"] for u in admin.get(URL, {"search": "zara"}).json()["data"]] == ["Zara Accountant"]
    assert {u["role"]["code"] for u in admin.get(URL, {"role": "FARMER"}).json()["data"]} == {"FARMER"}
    assert admin.get(URL, {"is_active": "false"}).json()["meta"]["pagination"]["total"] == 1
    assert admin.get(URL, {"portal": "FARMER"}).json()["meta"]["pagination"]["total"] == 1


def test_update_user_records_changes(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    user = make_user("ACCOUNTANT")
    r = admin.patch(f"{URL}{user.pk}/", {"full_name": "Renamed", "role": "ACCOUNTS_MANAGER"}, format="json")
    assert r.status_code == 200
    assert r.json()["data"]["role"]["code"] == "ACCOUNTS_MANAGER"
    entry = AuditLog.objects.filter(action=AuditAction.USER_UPDATED, entity_id=str(user.pk)).get()
    assert entry.changes["role"] == {"from": "ACCOUNTANT", "to": "ACCOUNTS_MANAGER"}


def test_role_change_ends_existing_sessions(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    user = make_user("ACCOUNTANT")
    device = APIClient()
    login(device, user)
    admin.patch(f"{URL}{user.pk}/", {"role": "ACCOUNTS_MANAGER"}, format="json")
    assert device.get("/api/v1/auth/me/").status_code == 401


def test_cannot_move_between_farmer_and_staff(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    farmer = make_user("FARMER")
    r = admin.patch(f"{URL}{farmer.pk}/", {"role": "ACCOUNTANT", "email": "x@example.com"}, format="json")
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_role_change"


def test_users_cannot_be_deleted(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    user = make_user("ACCOUNTANT")
    assert admin.delete(f"{URL}{user.pk}/").status_code == 405
    assert User.objects.filter(pk=user.pk).exists()


def test_deactivate_and_reactivate(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    user = make_user("ACCOUNTANT")
    r = admin.post(f"{URL}{user.pk}/deactivate/")
    assert r.status_code == 200 and r.json()["data"]["is_active"] is False
    assert r.json()["data"]["deactivated_at"]
    r = admin.post(f"{URL}{user.pk}/activate/")
    assert r.json()["data"]["is_active"] is True
    actions = set(AuditLog.objects.filter(entity_id=str(user.pk)).values_list("action", flat=True))
    assert {AuditAction.USER_DEACTIVATED, AuditAction.USER_ACTIVATED} <= actions


def test_admin_sets_temporary_password(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    user = make_user("ACCOUNTANT")
    r = admin.post(f"{URL}{user.pk}/set-password/", {"password": "Temp#2026pass"}, format="json")
    assert r.status_code == 200
    user.refresh_from_db()
    assert user.check_password("Temp#2026pass") and user.must_change_password


def test_admin_cannot_reset_own_password_via_admin_endpoint(auth_client):
    admin, me = auth_client("SUPER_ADMIN")
    r = admin.post(f"{URL}{me.pk}/set-password/", {"password": "Temp#2026pass"}, format="json")
    assert r.status_code == 400


def test_user_detail_includes_effective_permissions(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    manager = make_user("FACTORY_MANAGER")
    data = admin.get(f"{URL}{manager.pk}/").json()["data"]
    assert data["permissions"] == [
        "audit.view",
        "complaints.manage",
        "complaints.view",
        "deliveries.cancel",
        "deliveries.export",
        "deliveries.view",
        "farmers.approve",
        "farmers.export",
        "farmers.suspend",
        "farmers.view",
        "farmers.view_bank",
        "finance.export",
        "finance.rates_approve",
        "finance.view",
        "land.view",
        "locations.manage",
        "portal.manage",
        "roles.view",
        "seasons.manage",
        "settings.manage",
        "users.view",
        "varieties.manage",
        "vehicles.manage",
        "weighbridge.correct_approve",
        "weighbridge.devices",
        "weighbridge.export",
        "weighbridge.view",
    ]
