from datetime import timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog
from conftest import PASSWORD

pytestmark = pytest.mark.django_db
URL = "/api/v1/auth/login/"


def post_login(api, portal, identifier, password=PASSWORD):
    return api.post(URL, {"portal": portal, "identifier": identifier, "password": password}, format="json")


@pytest.mark.parametrize(
    ("role", "portal", "allowed"),
    [
        ("SUPER_ADMIN", "admin", True),
        ("FACTORY_MANAGER", "admin", True),
        ("REGISTRATION_OFFICER", "admin", False),
        ("ACCOUNTANT", "admin", False),
        ("SUPER_ADMIN", "staff", True),
        ("REGISTRATION_OFFICER", "staff", True),
        ("WEIGHBRIDGE_OPERATOR", "staff", True),
        ("ACCOUNTS_MANAGER", "staff", True),
        ("ACCOUNTANT", "staff", True),
        ("FARMER", "staff", False),
        ("FARMER", "admin", False),
    ],
)
def test_portal_access_by_role(api, make_user, role, portal, allowed):
    user = make_user(role)
    response = post_login(api, portal, user.username)
    assert (response.status_code == 200) is allowed
    if not allowed:
        assert response.json()["error"]["code"] == "invalid_credentials"


def test_farmer_signs_in_with_mobile_number(api, make_user):
    farmer = make_user("FARMER")
    response = post_login(api, "farmer", f"+91 {farmer.mobile}")
    assert response.status_code == 200
    assert response.json()["data"]["user"]["role"]["code"] == "FARMER"


def test_staff_cannot_use_farmer_portal(api, make_user):
    staff = make_user("ACCOUNTANT", mobile="9876500001", email=None)
    assert post_login(api, "farmer", staff.mobile).status_code == 400


def test_successful_login_returns_access_token_and_secure_cookies(api, make_user):
    user = make_user("REGISTRATION_OFFICER")
    response = post_login(api, "staff", user.username)
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["access"] and data["access_expires_at"]
    assert "refresh" not in data  # refresh token is never exposed to JavaScript
    assert data["user"]["username"] == user.username
    refresh_cookie = response.cookies["sc_refresh"]
    assert refresh_cookie["httponly"]
    assert refresh_cookie["samesite"] == "Strict"
    assert refresh_cookie["path"] == "/api/v1/auth/"
    assert refresh_cookie["secure"]
    assert not response.cookies["sc_csrf"]["httponly"]


def test_login_with_email_is_case_insensitive(api, make_user):
    make_user("ACCOUNTANT", email="kavita@factory.in")
    assert post_login(api, "staff", "KAVITA@factory.in").status_code == 200


def test_wrong_password_and_unknown_user_give_same_error(api, make_user):
    user = make_user("ACCOUNTANT")
    wrong = post_login(api, "staff", user.username, "Wrong#pass1")
    unknown = post_login(api, "staff", "nobody", "Wrong#pass1")
    assert wrong.status_code == unknown.status_code == 400
    assert wrong.json()["error"]["message"] == unknown.json()["error"]["message"]


def test_inactive_user_cannot_login(api, make_user):
    user = make_user("ACCOUNTANT", is_active=False)
    response = post_login(api, "staff", user.username)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_credentials"


def test_account_locks_after_repeated_failures(api, make_user):
    user = make_user("ACCOUNTANT")
    for _ in range(4):
        assert post_login(api, "staff", user.username, "Wrong#pass1").status_code == 400
    fifth = post_login(api, "staff", user.username, "Wrong#pass1")
    assert fifth.status_code == 423
    assert fifth.json()["error"]["code"] == "account_locked"
    # Even the correct password is refused while locked.
    assert post_login(api, "staff", user.username).status_code == 423
    assert AuditLog.objects.filter(action=AuditAction.ACCOUNT_LOCKED, entity_id=str(user.pk)).exists()
    user.refresh_from_db()
    assert user.notifications.filter(category="SECURITY").exists()


def test_lock_expires(api, make_user):
    user = make_user("ACCOUNTANT", locked_until=timezone.now() - timedelta(seconds=1))
    assert post_login(api, "staff", user.username).status_code == 200


def test_successful_login_resets_failure_counter(api, make_user):
    user = make_user("ACCOUNTANT")
    for _ in range(3):
        post_login(api, "staff", user.username, "Wrong#pass1")
    assert post_login(api, "staff", user.username).status_code == 200
    user.refresh_from_db()
    assert user.failed_login_attempts == 0
    assert user.last_login is not None


def test_login_events_are_audited_without_passwords(api, make_user):
    user = make_user("ACCOUNTANT")
    post_login(api, "staff", user.username, "Wrong#pass1")
    post_login(api, "staff", user.username)
    actions = list(AuditLog.objects.filter(entity_id=str(user.pk)).values_list("action", flat=True))
    assert AuditAction.LOGIN in actions and AuditAction.LOGIN_FAILED in actions
    for entry in AuditLog.objects.all():
        assert PASSWORD not in str(entry.changes)
        assert "Wrong#pass1" not in str(entry.changes)


def test_unknown_portal_rejected(api, make_user):
    user = make_user("ACCOUNTANT")
    assert post_login(api, "root", user.username).status_code == 400
