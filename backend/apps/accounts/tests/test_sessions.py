import pytest
from rest_framework.test import APIClient

from apps.audit.models import AuditAction, AuditLog
from conftest import csrf_headers, login

pytestmark = pytest.mark.django_db
REFRESH = "/api/v1/auth/token/refresh/"
LOGOUT = "/api/v1/auth/logout/"
ME = "/api/v1/auth/me/"


def test_me_returns_profile_role_and_permissions(auth_client):
    client, user = auth_client("FACTORY_MANAGER")
    data = client.get(ME).json()["data"]
    assert data["username"] == user.username
    assert data["role"] == {"code": "FACTORY_MANAGER", "name": "Factory Manager", "portal": "ADMIN"}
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


def test_refresh_requires_cookie(api):
    response = api.post(REFRESH)
    assert response.status_code == 401


def test_refresh_requires_matching_csrf_header(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    assert client.post(REFRESH).status_code == 403
    assert client.post(REFRESH, HTTP_X_CSRF_TOKEN="forged").status_code == 403


def test_refresh_rotates_token_and_old_token_cannot_be_reused(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    old_refresh = client.cookies["sc_refresh"].value
    response = client.post(REFRESH, **csrf_headers(client))
    assert response.status_code == 200
    assert response.json()["data"]["access"]
    assert client.cookies["sc_refresh"].value != old_refresh

    attacker = APIClient()
    attacker.cookies["sc_refresh"] = old_refresh
    attacker.cookies["sc_csrf"] = "x"
    replay = attacker.post(REFRESH, HTTP_X_CSRF_TOKEN="x")
    assert replay.status_code == 401
    assert AuditLog.objects.filter(action=AuditAction.TOKEN_REUSE).exists()


def test_refreshed_access_token_works(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    access = client.post(REFRESH, **csrf_headers(client)).json()["data"]["access"]
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    assert client.get(ME).status_code == 200


def test_logout_revokes_refresh_token_and_clears_cookies(auth_client):
    client, user = auth_client("ACCOUNTANT")
    refresh = client.cookies["sc_refresh"].value
    csrf = csrf_headers(client)
    response = client.post(LOGOUT, **csrf)
    assert response.status_code == 204
    assert client.cookies["sc_refresh"].value == ""
    assert AuditLog.objects.filter(action=AuditAction.LOGOUT, entity_id=str(user.pk)).exists()

    replay = APIClient()
    replay.cookies["sc_refresh"] = refresh
    replay.cookies["sc_csrf"] = "x"
    assert replay.post(REFRESH, HTTP_X_CSRF_TOKEN="x").status_code == 401


def test_logout_without_session_is_harmless(api):
    assert api.post(LOGOUT).status_code == 204


def test_logout_with_cookie_requires_csrf(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    assert client.post(LOGOUT).status_code == 403


def test_deactivated_user_access_token_stops_working(auth_client, make_user):
    client, user = auth_client("ACCOUNTANT")
    admin_client, _ = auth_client("SUPER_ADMIN")
    assert admin_client.post(f"/api/v1/users/{user.pk}/deactivate/").status_code == 200
    assert client.get(ME).status_code == 401
    assert client.post(REFRESH, **csrf_headers(client)).status_code == 401


def test_sessions_on_other_devices_end_after_password_change(make_user):
    user = make_user("ACCOUNTANT")
    phone, laptop = APIClient(), APIClient()
    login(phone, user)
    login(laptop, user)
    response = laptop.post(
        "/api/v1/auth/password/change/",
        {"current_password": "Sugar#2026cane", "new_password": "Fresh#pass2027"},
        format="json",
    )
    assert response.status_code == 200
    # The laptop gets a fresh session; the phone's tokens are dead.
    laptop.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['data']['access']}")
    assert laptop.get(ME).status_code == 200
    assert phone.get(ME).status_code == 401
    assert phone.post(REFRESH, **csrf_headers(phone)).status_code == 401


def test_profile_update_changes_name_and_email_only(auth_client):
    client, user = auth_client("ACCOUNTANT")
    response = client.patch(
        ME, {"full_name": "New Name", "email": "new@example.com", "username": "hacker"}, format="json"
    )
    assert response.status_code == 200
    user.refresh_from_db()
    assert user.full_name == "New Name"
    assert user.email == "new@example.com"
    assert user.username != "hacker"
