"""Backend-enforced role-based access control across every Phase 1 endpoint."""

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Permission, Role, User

pytestmark = pytest.mark.django_db

ALL_ROLES = [
    "SUPER_ADMIN",
    "FACTORY_MANAGER",
    "REGISTRATION_OFFICER",
    "WEIGHBRIDGE_OPERATOR",
    "ACCOUNTS_MANAGER",
    "ACCOUNTANT",
    "FARMER",
]

# endpoint -> roles that may use it (everyone else must get 403)
READ_MATRIX = {
    "/api/v1/users/": {"SUPER_ADMIN", "FACTORY_MANAGER"},
    "/api/v1/roles/": {"SUPER_ADMIN", "FACTORY_MANAGER"},
    "/api/v1/permissions/": {"SUPER_ADMIN", "FACTORY_MANAGER"},
    "/api/v1/audit-logs/": {"SUPER_ADMIN", "FACTORY_MANAGER"},
}


@pytest.mark.parametrize("role", ALL_ROLES)
@pytest.mark.parametrize("url", list(READ_MATRIX))
def test_read_permission_matrix(auth_client, role, url):
    client, _ = auth_client(role)
    response = client.get(url)
    expected = 200 if role in READ_MATRIX[url] else 403
    assert response.status_code == expected, (role, url, response.content)


@pytest.mark.parametrize("role", ALL_ROLES)
def test_only_super_admin_can_create_users(auth_client, role):
    client, _ = auth_client(role)
    response = client.post(
        "/api/v1/users/",
        {
            "full_name": "New Clerk",
            "role": "ACCOUNTANT",
            "username": "newclerk",
            "email": "c@example.com",
            "password": "Clerk#2026pass",
        },
        format="json",
    )
    assert response.status_code == (201 if role == "SUPER_ADMIN" else 403)


@pytest.mark.parametrize("role", ALL_ROLES)
def test_only_super_admin_can_change_role_permissions(auth_client, role):
    client, _ = auth_client(role)
    target = Role.objects.get(code="ACCOUNTANT")
    response = client.put(f"/api/v1/roles/{target.pk}/permissions/", {"permissions": ["audit.view"]}, format="json")
    assert response.status_code == (200 if role == "SUPER_ADMIN" else 403)


@pytest.mark.parametrize(
    "url", ["/api/v1/users/", "/api/v1/roles/", "/api/v1/audit-logs/", "/api/v1/notifications/", "/api/v1/auth/me/"]
)
def test_anonymous_requests_are_rejected(url):
    assert APIClient().get(url).status_code == 401


def test_every_authenticated_role_can_read_own_profile(auth_client):
    for role in ALL_ROLES:
        client, user = auth_client(role)
        assert client.get("/api/v1/auth/me/").json()["data"]["id"] == user.pk


def test_farmer_gets_no_staff_permissions(auth_client):
    client, _ = auth_client("FARMER")
    assert client.get("/api/v1/auth/me/").json()["data"]["permissions"] == []


def test_allow_override_grants_a_permission(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    clerk_client, clerk = auth_client("ACCOUNTANT")
    assert clerk_client.get("/api/v1/audit-logs/").status_code == 403
    r = admin.put(
        f"/api/v1/users/{clerk.pk}/permissions/",
        {"overrides": [{"permission": "audit.view", "effect": "ALLOW", "reason": "Month-end review"}]},
        format="json",
    )
    assert r.status_code == 200
    assert clerk_client.get("/api/v1/audit-logs/").status_code == 200


def test_deny_override_removes_a_role_permission(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    manager_client, manager = auth_client("FACTORY_MANAGER")
    assert manager_client.get("/api/v1/audit-logs/").status_code == 200
    admin.put(
        f"/api/v1/users/{manager.pk}/permissions/",
        {"overrides": [{"permission": "audit.view", "effect": "DENY"}]},
        format="json",
    )
    assert manager_client.get("/api/v1/audit-logs/").status_code == 403


def test_overrides_cannot_target_super_admin_or_self(auth_client, make_user):
    admin, me = auth_client("SUPER_ADMIN")
    other_admin = make_user("SUPER_ADMIN")
    body = {"overrides": [{"permission": "audit.view", "effect": "DENY"}]}
    assert admin.put(f"/api/v1/users/{other_admin.pk}/permissions/", body, format="json").status_code == 400
    assert admin.put(f"/api/v1/users/{me.pk}/permissions/", body, format="json").status_code == 400


def test_unknown_permission_codes_rejected(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    clerk = make_user("ACCOUNTANT")
    r = admin.put(
        f"/api/v1/users/{clerk.pk}/permissions/",
        {"overrides": [{"permission": "payments.approve", "effect": "ALLOW"}]},
        format="json",
    )
    assert r.status_code == 400
    role = Role.objects.get(code="ACCOUNTANT")
    assert (
        admin.put(f"/api/v1/roles/{role.pk}/permissions/", {"permissions": ["nope.nope"]}, format="json").status_code
        == 400
    )


def test_role_permission_change_takes_effect_immediately(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    clerk_client, _ = auth_client("REGISTRATION_OFFICER")
    role = Role.objects.get(code="REGISTRATION_OFFICER")
    assert clerk_client.get("/api/v1/users/").status_code == 403
    admin.put(f"/api/v1/roles/{role.pk}/permissions/", {"permissions": ["users.view"]}, format="json")
    assert clerk_client.get("/api/v1/users/").status_code == 200


def test_super_admin_and_farmer_roles_are_not_editable(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    for code in ("SUPER_ADMIN", "FARMER"):
        role = Role.objects.get(code=code)
        assert (
            admin.put(
                f"/api/v1/roles/{role.pk}/permissions/", {"permissions": ["audit.view"]}, format="json"
            ).status_code
            == 400
        )


def test_roles_endpoint_lists_all_seven_roles_with_permissions(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    roles = admin.get("/api/v1/roles/").json()["data"]
    assert [r["code"] for r in roles] == ALL_ROLES
    super_admin = roles[0]
    assert set(super_admin["permissions"]) == set(Permission.objects.values_list("code", flat=True))
    assert super_admin["editable"] is False


def test_manager_with_create_override_cannot_create_super_admin(auth_client):
    admin, _ = auth_client("SUPER_ADMIN")
    manager_client, manager = auth_client("FACTORY_MANAGER")
    admin.put(
        f"/api/v1/users/{manager.pk}/permissions/",
        {"overrides": [{"permission": "users.create", "effect": "ALLOW"}]},
        format="json",
    )
    body = {"full_name": "Sneaky", "username": "sneaky", "email": "s@example.com", "password": "Sneaky#2026pass"}
    assert manager_client.post("/api/v1/users/", {**body, "role": "SUPER_ADMIN"}, format="json").status_code == 403
    assert manager_client.post("/api/v1/users/", {**body, "role": "ACCOUNTANT"}, format="json").status_code == 201


def test_manager_cannot_modify_super_admin(auth_client, make_user):
    admin, _ = auth_client("SUPER_ADMIN")
    manager_client, manager = auth_client("FACTORY_MANAGER")
    target = make_user("SUPER_ADMIN")
    admin.put(
        f"/api/v1/users/{manager.pk}/permissions/",
        {
            "overrides": [
                {"permission": p, "effect": "ALLOW"}
                for p in ("users.update", "users.deactivate", "users.reset_password")
            ]
        },
        format="json",
    )
    assert (
        manager_client.patch(f"/api/v1/users/{target.pk}/", {"full_name": "Changed"}, format="json").status_code == 403
    )
    assert manager_client.post(f"/api/v1/users/{target.pk}/deactivate/").status_code == 403
    assert (
        manager_client.post(
            f"/api/v1/users/{target.pk}/set-password/", {"password": "Taken#over2026"}, format="json"
        ).status_code
        == 403
    )


def test_last_active_super_admin_is_protected(auth_client):
    admin, me = auth_client("SUPER_ADMIN")
    assert User.objects.filter(role__code="SUPER_ADMIN", is_active=True).count() == 1
    assert admin.post(f"/api/v1/users/{me.pk}/deactivate/").json()["error"]["code"] == "self_deactivation"
    assert admin.patch(f"/api/v1/users/{me.pk}/", {"role": "ACCOUNTANT"}, format="json").status_code == 400


def test_super_admin_cannot_deactivate_last_other_super_admin_scenario(auth_client, make_user):
    admin, me = auth_client("SUPER_ADMIN")
    other = make_user("SUPER_ADMIN")
    # two active super admins: deactivating the other one is allowed
    assert admin.post(f"/api/v1/users/{other.pk}/deactivate/").status_code == 200
