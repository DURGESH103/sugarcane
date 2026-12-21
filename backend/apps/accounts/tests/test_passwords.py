import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.accounts.models import User
from conftest import PASSWORD, login

pytestmark = pytest.mark.django_db
FORGOT = "/api/v1/auth/password/forgot/"
RESET = "/api/v1/auth/password/reset/"
CHANGE = "/api/v1/auth/password/change/"
NEW = "Harvest#2027cane"


def last_sms_code(outbox):
    return outbox[-1]["message"].split()[0]


def test_reset_password_by_sms_code(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    assert api.post(FORGOT, {"identifier": farmer.mobile}, format="json").status_code == 200
    code = last_sms_code(sms_outbox)
    response = api.post(RESET, {"identifier": farmer.mobile, "code": code, "new_password": NEW}, format="json")
    assert response.status_code == 200
    farmer.refresh_from_db()
    assert farmer.check_password(NEW)


def test_staff_without_mobile_gets_reset_code_by_email(api, make_user):
    user = make_user("ACCOUNTANT", email="acc@example.com")
    api.post(FORGOT, {"identifier": "acc@example.com"}, format="json")
    assert len(mail.outbox) == 1
    code = mail.outbox[0].body.split()[0]
    response = api.post(RESET, {"identifier": user.username, "code": code, "new_password": NEW}, format="json")
    assert response.status_code == 200


def test_forgot_password_does_not_reveal_accounts(api, sms_outbox):
    response = api.post(FORGOT, {"identifier": "ghost-user"}, format="json")
    assert response.status_code == 200
    assert "If the details match" in response.json()["data"]["detail"]
    assert sms_outbox == [] and mail.outbox == []


def test_weak_new_password_rejected_without_consuming_code(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(FORGOT, {"identifier": farmer.mobile}, format="json")
    code = last_sms_code(sms_outbox)
    weak = api.post(RESET, {"identifier": farmer.mobile, "code": code, "new_password": "12345678"}, format="json")
    assert weak.status_code == 400
    assert "new_password" in weak.json()["error"]["fields"]
    ok = api.post(RESET, {"identifier": farmer.mobile, "code": code, "new_password": NEW}, format="json")
    assert ok.status_code == 200


def test_wrong_reset_code_rejected(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(FORGOT, {"identifier": farmer.mobile}, format="json")
    good = last_sms_code(sms_outbox)
    bad = "000000" if good != "000000" else "111111"
    r = api.post(RESET, {"identifier": farmer.mobile, "code": bad, "new_password": NEW}, format="json")
    assert r.status_code == 400 and "code" in r.json()["error"]["fields"]


def test_reset_signs_out_all_sessions_and_unlocks(api, make_user, sms_outbox):
    from datetime import timedelta

    from django.utils import timezone

    user = make_user("ACCOUNTANT", mobile="9811111111", email=None)
    device = APIClient()
    login(device, user)
    User.objects.filter(pk=user.pk).update(locked_until=timezone.now() + timedelta(minutes=10))
    api.post(FORGOT, {"identifier": user.username}, format="json")
    api.post(
        RESET, {"identifier": user.username, "code": last_sms_code(sms_outbox), "new_password": NEW}, format="json"
    )
    assert device.get("/api/v1/auth/me/").status_code == 401
    user.refresh_from_db()
    assert user.locked_until is None
    assert login(APIClient(), user, password=NEW).status_code == 200


def test_change_password_requires_correct_current_password(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    r = client.post(CHANGE, {"current_password": "Wrong#123", "new_password": NEW}, format="json")
    assert r.status_code == 400
    assert "current_password" in r.json()["error"]["fields"]


def test_change_password_rejects_same_password(auth_client):
    client, _ = auth_client("ACCOUNTANT")
    r = client.post(CHANGE, {"current_password": PASSWORD, "new_password": PASSWORD}, format="json")
    assert r.status_code == 400


@pytest.mark.parametrize("weak", ["short1A", "password123", "12345678901", "abcdefghij"])
def test_password_policy(auth_client, weak):
    client, _ = auth_client("ACCOUNTANT")
    r = client.post(CHANGE, {"current_password": PASSWORD, "new_password": weak}, format="json")
    assert r.status_code == 400
    assert "new_password" in r.json()["error"]["fields"]


def test_forced_password_change_blocks_other_endpoints(make_user):
    user = make_user("SUPER_ADMIN", must_change_password=True)
    client = APIClient()
    data = login(client, user).json()["data"]
    assert data["user"]["must_change_password"] is True
    blocked = client.get("/api/v1/users/")
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "password_change_required"
    assert client.get("/api/v1/auth/me/").status_code == 200

    changed = client.post(CHANGE, {"current_password": PASSWORD, "new_password": NEW}, format="json")
    assert changed.status_code == 200
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {changed.json()['data']['access']}")
    assert client.get("/api/v1/users/").status_code == 200


def test_passwords_are_hashed(make_user):
    user = make_user("ACCOUNTANT")
    assert PASSWORD not in user.password
    assert user.password.startswith(("md5$", "argon2"))
