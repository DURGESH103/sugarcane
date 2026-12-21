from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.accounts.models import OTPRequest

pytestmark = pytest.mark.django_db
REQUEST = "/api/v1/auth/otp/request/"
VERIFY = "/api/v1/auth/otp/verify/"


def sent_code(outbox):
    return outbox[-1]["message"].split()[0]


def test_farmer_can_sign_in_with_sms_code(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    response = api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    assert response.status_code == 200
    assert "code" not in str(response.json()["data"]).lower().replace("verification code", "")
    assert len(sms_outbox) == 1 and sms_outbox[0]["to"] == farmer.mobile
    login = api.post(VERIFY, {"mobile": farmer.mobile, "code": sent_code(sms_outbox)}, format="json")
    assert login.status_code == 200
    assert login.json()["data"]["user"]["is_mobile_verified"] is True


def test_code_is_stored_hashed(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    otp = OTPRequest.objects.get(user=farmer)
    assert sent_code(sms_outbox) not in otp.code_hash


def test_code_can_be_used_only_once(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    code = sent_code(sms_outbox)
    assert api.post(VERIFY, {"mobile": farmer.mobile, "code": code}, format="json").status_code == 200
    assert api.post(VERIFY, {"mobile": farmer.mobile, "code": code}, format="json").status_code == 400


def test_unknown_number_gets_same_response_and_no_sms(api, sms_outbox):
    response = api.post(REQUEST, {"mobile": "9123456789"}, format="json")
    assert response.status_code == 200
    assert sms_outbox == []


def test_staff_numbers_do_not_receive_login_codes(api, make_user, sms_outbox):
    staff = make_user("ACCOUNTANT", mobile="9876512345", email=None)
    assert api.post(REQUEST, {"mobile": staff.mobile}, format="json").status_code == 200
    assert sms_outbox == []


def test_code_locks_after_three_wrong_attempts(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    good = sent_code(sms_outbox)
    bad = "000000" if good != "000000" else "111111"
    for _ in range(2):
        r = api.post(VERIFY, {"mobile": farmer.mobile, "code": bad}, format="json")
        assert r.json()["error"]["code"] == "invalid_otp"
    third = api.post(VERIFY, {"mobile": farmer.mobile, "code": bad}, format="json")
    assert third.json()["error"]["code"] == "otp_locked"
    # The correct code no longer works once locked.
    assert api.post(VERIFY, {"mobile": farmer.mobile, "code": good}, format="json").status_code == 400


def test_expired_code_is_rejected(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    OTPRequest.objects.filter(user=farmer).update(expires_at=timezone.now() - timedelta(seconds=1))
    r = api.post(VERIFY, {"mobile": farmer.mobile, "code": sent_code(sms_outbox)}, format="json")
    assert r.status_code == 400


def test_new_code_supersedes_previous(api, make_user, sms_outbox):
    from django.core.cache import cache

    farmer = make_user("FARMER")
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    first = sent_code(sms_outbox)
    cache.clear()  # skip the resend cooldown
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    second = sent_code(sms_outbox)
    if first != second:
        assert api.post(VERIFY, {"mobile": farmer.mobile, "code": first}, format="json").status_code == 400
    assert api.post(VERIFY, {"mobile": farmer.mobile, "code": second}, format="json").status_code == 200


def test_resend_cooldown(api, make_user):
    farmer = make_user("FARMER")
    assert api.post(REQUEST, {"mobile": farmer.mobile}, format="json").status_code == 200
    second = api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    assert second.status_code == 429
    assert second.json()["error"]["code"] == "otp_cooldown"


def test_cooldown_applies_to_unknown_numbers_too(api):
    assert api.post(REQUEST, {"mobile": "9123456780"}, format="json").status_code == 200
    assert api.post(REQUEST, {"mobile": "9123456780"}, format="json").status_code == 429


@override_settings(
    OTP={"LENGTH": 6, "TTL_SECONDS": 300, "MAX_ATTEMPTS": 3, "RESEND_COOLDOWN_SECONDS": 0, "MAX_PER_HOUR": 2}
)
def test_hourly_cap(api, make_user):
    farmer = make_user("FARMER")
    assert api.post(REQUEST, {"mobile": farmer.mobile}, format="json").status_code == 200
    assert api.post(REQUEST, {"mobile": farmer.mobile}, format="json").status_code == 200
    third = api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    assert third.status_code == 429 and third.json()["error"]["code"] == "otp_limit"


def test_invalid_mobile_format_rejected(api):
    response = api.post(REQUEST, {"mobile": "12345"}, format="json")
    assert response.status_code == 400
    assert "mobile" in response.json()["error"]["fields"]


def test_inactive_farmer_cannot_use_otp(api, make_user, sms_outbox):
    farmer = make_user("FARMER", is_active=False)
    api.post(REQUEST, {"mobile": farmer.mobile}, format="json")
    assert sms_outbox == []
