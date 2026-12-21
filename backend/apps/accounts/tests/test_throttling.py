import pytest
from django.conf import settings
from django.test import override_settings
from rest_framework.settings import api_settings

from apps.accounts.throttles import LoginThrottle

pytestmark = pytest.mark.django_db


def test_login_endpoint_is_rate_limited_per_ip(api):
    rates = {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"], "auth_login": "3/min"}
    try:
        with override_settings(REST_FRAMEWORK={**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": rates}):
            api_settings.reload()
            LoginThrottle.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
            body = {"portal": "staff", "identifier": "nobody", "password": "x"}
            codes = [api.post("/api/v1/auth/login/", body, format="json").status_code for _ in range(4)]
            assert codes == [400, 400, 400, 429]
            last = api.post("/api/v1/auth/login/", body, format="json").json()
            assert last["error"]["code"] == "throttled"
            assert last["error"]["retry_after"] > 0
    finally:
        # Restore only after the override has ended, or the low test rate leaks into later tests.
        api_settings.reload()
        LoginThrottle.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
    assert LoginThrottle.THROTTLE_RATES["auth_login"] != "3/min"
