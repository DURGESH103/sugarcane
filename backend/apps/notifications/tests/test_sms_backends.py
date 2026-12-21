import json

from apps.accounts.checks import sms_backend_check
from apps.notifications.sms import send_sms


def test_file_backend_appends_json_lines(settings, tmp_path):
    outbox = tmp_path / "sms.jsonl"
    settings.SMS_BACKEND = "apps.notifications.sms.FileSMSBackend"
    settings.SMS_FILE_PATH = str(outbox)
    send_sms("9800000007", "Your code is 123456", purpose="LOGIN")
    send_sms("9800000008", "Second", purpose="RESET")
    lines = [json.loads(line) for line in outbox.read_text(encoding="utf-8").splitlines()]
    assert [(m["to"], m["purpose"], m["message"]) for m in lines] == [
        ("9800000007", "LOGIN", "Your code is 123456"),
        ("9800000008", "RESET", "Second"),
    ]
    assert all(m["sent_at"] for m in lines)


def test_dev_sms_backends_warn_when_debug_is_off(settings):
    settings.DEBUG = False
    for backend in ("ConsoleSMSBackend", "FileSMSBackend", "LocMemSMSBackend"):
        settings.SMS_BACKEND = f"apps.notifications.sms.{backend}"
        assert [issue.id for issue in sms_backend_check(None)] == ["sugarcane.W001"]


def test_no_sms_warning_in_debug(settings):
    settings.DEBUG = True
    settings.SMS_BACKEND = "apps.notifications.sms.FileSMSBackend"
    assert sms_backend_check(None) == []
