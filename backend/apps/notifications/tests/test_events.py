"""Event notifications: channels per event, background sending, retries, MSG91 and the admin screens."""

import io
import json
import logging
import urllib.error
from unittest import mock

import pytest
from django.core import mail

from apps.audit.models import AuditAction, AuditLog
from apps.notifications import events
from apps.notifications.delivery import retry_delay
from apps.notifications.models import (
    DeliveryStatus,
    Notification,
    NotificationDelivery,
    NotificationEvent,
    NotificationSetting,
)
from apps.notifications.sms import LocMemSMSBackend, MSG91SMSBackend, SMSError

pytestmark = pytest.mark.django_db
SETTINGS = "/api/v1/notifications/settings/"
LOG = "/api/v1/notifications/deliveries/"


@pytest.fixture
def farmer_user(make_user):
    return make_user("FARMER", email="kisan@example.com")


def person(user):
    return events.Recipient(user=user, mobile=user.mobile, email=user.email or "", link="/farmer")


def emit_now(captured, event, recipients, **message):
    with captured(execute=True):
        events.emit(
            event,
            events.Message(**{"title": "Title", "body": "Body text", "sms": "sms text", **message}),
            recipients,
        )


def test_defaults_in_app_always_sms_and_email_per_event(farmer_user, sms_outbox, django_capture_on_commit_callbacks):
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)], values=["P1"])
    assert Notification.objects.filter(user=farmer_user, title="Title", category="PAYMENT").count() == 1
    assert [m["message"] for m in sms_outbox] == ["SugarCane Connect: sms text"]
    assert sms_outbox[0]["purpose"] == "PAYMENT_PAID" and sms_outbox[0]["values"] == ["P1"]
    assert [m.to for m in mail.outbox] == [["kisan@example.com"]]
    assert set(NotificationDelivery.objects.values_list("status", flat=True)) == {DeliveryStatus.SENT}

    # "Delivery recorded" sends no SMS and no email unless an administrator switches them on.
    sms_outbox.clear()
    mail.outbox.clear()
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.DELIVERY_RECORDED, [person(farmer_user)])
    assert sms_outbox == [] and mail.outbox == []
    assert Notification.objects.filter(user=farmer_user).count() == 2  # in-app is always on


def test_administrator_choice_overrides_the_default(farmer_user, sms_outbox, django_capture_on_commit_callbacks):
    NotificationSetting.objects.create(event=NotificationEvent.PAYMENT_PAID, sms_enabled=False, email_enabled=False)
    NotificationSetting.objects.create(event=NotificationEvent.DELIVERY_RECORDED, sms_enabled=True)
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)])
    assert sms_outbox == [] and mail.outbox == []
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.DELIVERY_RECORDED, [person(farmer_user)])
    assert len(sms_outbox) == 1 and mail.outbox == []


def test_nothing_is_sent_when_the_action_rolls_back(farmer_user, sms_outbox, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        events.emit(NotificationEvent.PAYMENT_PAID, events.Message("T", "B", "s"), [person(farmer_user)])
    assert len(callbacks) == 1  # waits for the commit, which never happens here
    assert sms_outbox == [] and not Notification.objects.filter(user=farmer_user).exists()


def test_staff_recipients_follow_permissions(make_user):
    officer = make_user("REGISTRATION_OFFICER")
    accountant = make_user("ACCOUNTANT")
    admin = make_user("SUPER_ADMIN")
    inactive = make_user("REGISTRATION_OFFICER", is_active=False)
    users = {r.user for r in events.staff_with("farmers.verify")}
    assert officer in users and admin in users
    assert accountant not in users and inactive not in users
    assert all(r.mobile == "" for r in events.staff_with("farmers.verify"))  # staff never get SMS


def test_temporary_failures_are_retried_then_marked_failed(
    farmer_user, sms_outbox, django_capture_on_commit_callbacks, settings
):
    settings.NOTIFICATION_MAX_ATTEMPTS = 3
    LocMemSMSBackend.fail_with = SMSError("MSG91 could not be reached.")
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_FAILED, [person(farmer_user)])
    sms = NotificationDelivery.objects.get(channel="SMS")
    # Eager tasks in tests: the retries run at once instead of after 1 and 4 minutes.
    assert sms.status == DeliveryStatus.FAILED and sms.attempts == 3
    assert sms.last_error == "MSG91 could not be reached."
    assert NotificationDelivery.objects.get(channel="EMAIL").status == DeliveryStatus.SENT  # channels independent
    assert [retry_delay(n) for n in (1, 2, 3, 9)] == [60, 240, 960, 3600]


def test_permanent_failures_are_not_retried(farmer_user, django_capture_on_commit_callbacks):
    LocMemSMSBackend.fail_with = SMSError("No MSG91 template is configured for PAYMENT_PAID.", permanent=True)
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)])
    sms = NotificationDelivery.objects.get(channel="SMS")
    assert sms.status == DeliveryStatus.FAILED and sms.attempts == 1


def test_a_queue_outage_leaves_messages_for_the_sweeper(farmer_user, sms_outbox, django_capture_on_commit_callbacks):
    with mock.patch("apps.notifications.tasks.deliver.delay", side_effect=ConnectionError("redis down")):
        emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)])
    assert NotificationDelivery.objects.filter(status=DeliveryStatus.QUEUED).count() == 2
    from django.core.management import call_command

    out = io.StringIO()
    call_command("send_notifications", stdout=out)
    assert "Sent 2 queued message(s)." in out.getvalue()
    assert len(sms_outbox) == 1


# --------------------------------------------------------------------------- MSG91
class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def test_msg91_sends_the_dlt_template_with_values(settings):
    settings.MSG91_AUTH_KEY = "secret-auth-key"
    settings.MSG91_TEMPLATES = {"PAYMENT_PAID": "tmpl-123"}
    settings.MSG91_SENDER_ID = "SUGARC"
    reply = FakeResponse(json.dumps({"type": "success", "request_id": "req-9"}).encode())
    with mock.patch("urllib.request.urlopen", return_value=reply) as urlopen:
        ref = MSG91SMSBackend().send("98765 43210", "text", purpose="PAYMENT_PAID", values=["PAY-1", "5000.00"])
    assert ref == "req-9"
    request = urlopen.call_args.args[0]
    assert request.full_url == "https://control.msg91.com/api/v5/flow/"
    assert request.get_header("Authkey") == "secret-auth-key"
    body = json.loads(request.data)
    assert body["template_id"] == "tmpl-123" and body["sender"] == "SUGARC"
    assert body["recipients"] == [{"mobiles": "919876543210", "var1": "PAY-1", "var2": "5000.00"}]


def test_msg91_errors_never_contain_the_key(settings, farmer_user, django_capture_on_commit_callbacks, caplog):
    settings.SMS_BACKEND = "apps.notifications.sms.MSG91SMSBackend"
    settings.MSG91_AUTH_KEY = "secret-auth-key"
    settings.MSG91_TEMPLATES = {"PAYMENT_PAID": "tmpl-123"}
    with pytest.raises(SMSError) as missing:
        MSG91SMSBackend().send("9876543210", "x", purpose="DELIVERY_RECORDED")
    assert missing.value.permanent

    refused = urllib.error.HTTPError("u", 401, "Unauthorized", {}, io.BytesIO(b"{}"))
    with mock.patch("urllib.request.urlopen", side_effect=refused), caplog.at_level(logging.WARNING):
        emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)])
    sms = NotificationDelivery.objects.get(channel="SMS")
    assert sms.status == DeliveryStatus.FAILED and sms.attempts == 1  # 4xx: not retried
    assert "HTTP 401" in sms.last_error
    assert "secret-auth-key" not in caplog.text and "secret-auth-key" not in sms.last_error

    with mock.patch("urllib.request.urlopen", side_effect=urllib.error.URLError("timeout")):
        with pytest.raises(SMSError) as down:
            MSG91SMSBackend().send("9876543210", "x", purpose="PAYMENT_PAID")
    assert not down.value.permanent  # network trouble is retried


def test_msg91_rejection_in_the_reply_is_an_error(settings):
    settings.MSG91_AUTH_KEY = "k"
    settings.MSG91_TEMPLATES = {"LOGIN": "t"}
    reply = FakeResponse(json.dumps({"type": "error", "message": "Invalid template"}).encode())
    with mock.patch("urllib.request.urlopen", return_value=reply), pytest.raises(SMSError, match="Invalid template"):
        MSG91SMSBackend().send("9876543210", "x", purpose="LOGIN", values=["123456", "5"])


def test_sign_in_codes_are_sent_directly_and_never_logged(api, make_user, sms_outbox):
    farmer = make_user("FARMER")
    r = api.post("/api/v1/auth/otp/request/", {"mobile": farmer.mobile}, format="json")
    assert r.status_code == 200, r.content
    assert len(sms_outbox) == 1 and sms_outbox[0]["purpose"] == "LOGIN"
    code = sms_outbox[0]["values"][0]
    assert code.isdigit() and code in sms_outbox[0]["message"]
    assert not NotificationDelivery.objects.exists()


# --------------------------------------------------------------------------- admin screens
def test_settings_need_the_settings_permission(auth_client):
    for role in ("ACCOUNTANT", "REGISTRATION_OFFICER", "FARMER"):
        client, _ = auth_client(role)
        assert client.get(f"{SETTINGS}events/").status_code == 403
        assert client.get(LOG).status_code == 403
        assert client.get(f"{SETTINGS}channels/").status_code == 403
    client, _ = auth_client("FACTORY_MANAGER")
    assert client.get(f"{SETTINGS}events/").status_code == 200


def test_administrator_changes_channels_and_it_is_audited(auth_client):
    client, admin = auth_client("SUPER_ADMIN")
    rows = client.get(f"{SETTINGS}events/").json()["data"]
    assert len(rows) == len(NotificationEvent.values)
    recorded = next(r for r in rows if r["event"] == "DELIVERY_RECORDED")
    assert recorded["sms_enabled"] is False and recorded["is_default"] is True

    r = client.put(f"{SETTINGS}events/", {"event": "DELIVERY_RECORDED", "sms_enabled": True}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["data"]["sms_enabled"] is True and r.json()["data"]["is_default"] is False
    assert r.json()["data"]["email_enabled"] is False  # unchanged
    assert events.channels("DELIVERY_RECORDED") == (True, False)
    log = AuditLog.objects.get(action=AuditAction.NOTIFICATION_SETTINGS_SAVED)
    assert log.actor == admin and log.changes["sms"] == {"from": False, "to": True}

    bad = client.put(f"{SETTINGS}events/", {"event": "NOPE", "sms_enabled": True}, format="json")
    assert bad.status_code == 400

    status = client.get(f"{SETTINGS}channels/").json()["data"]
    assert status["sms_backend"] == "LocMemSMSBackend" and status["sms_live"] is False
    assert "secret" not in json.dumps(status).lower()


def test_delivery_log_filters_and_retry(auth_client, farmer_user, django_capture_on_commit_callbacks, sms_outbox):
    LocMemSMSBackend.fail_with = SMSError("down", permanent=True)
    emit_now(django_capture_on_commit_callbacks, NotificationEvent.PAYMENT_PAID, [person(farmer_user)])
    LocMemSMSBackend.fail_with = None
    client, _ = auth_client("SUPER_ADMIN")
    failed = client.get(LOG, {"status": "FAILED"}).json()["data"]
    assert len(failed) == 1 and failed[0]["channel"] == "SMS" and failed[0]["user_name"] == farmer_user.full_name
    sent = client.get(LOG, {"status": "SENT", "channel": "EMAIL"}).json()["data"]
    assert len(sent) == 1

    r = client.post(f"{LOG}{failed[0]['id']}/retry/")
    assert r.status_code == 200, r.content
    assert r.json()["data"]["status"] == "SENT" and len(sms_outbox) == 1
    assert client.post(f"{LOG}{failed[0]['id']}/retry/").status_code == 409  # only failed ones
    assert AuditLog.objects.filter(action=AuditAction.NOTIFICATION_RETRIED).count() == 1
