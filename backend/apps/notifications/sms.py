"""SMS delivery adapters.

A real provider (e.g. MSG91, Textlocal; DLT-registered templates required in India)
is added as another ``BaseSMSBackend`` subclass and selected with ``SMS_BACKEND``.
"""

import json
import logging

from django.conf import settings
from django.utils import timezone
from django.utils.module_loading import import_string

logger = logging.getLogger("sugarcane.sms")


class BaseSMSBackend:
    def send(self, to: str, message: str, *, purpose: str = "", template_id: str | None = None) -> None:
        raise NotImplementedError


class ConsoleSMSBackend(BaseSMSBackend):
    """Development only: writes the message to the server log instead of sending it."""

    def send(self, to, message, *, purpose="", template_id=None):
        logger.warning("[DEV SMS] to=%s purpose=%s message=%s", to, purpose, message)


class FileSMSBackend(BaseSMSBackend):
    """Development / end-to-end tests only: appends each message as a JSON line to ``SMS_FILE_PATH``.

    Lets automated browser tests read a one-time code the way a phone would receive it,
    without any API that exposes codes.
    """

    def send(self, to, message, *, purpose="", template_id=None):
        line = json.dumps({"to": to, "purpose": purpose, "message": message, "sent_at": timezone.now().isoformat()})
        with open(settings.SMS_FILE_PATH, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")


class LocMemSMSBackend(BaseSMSBackend):
    """Test backend: keeps messages in memory (``LocMemSMSBackend.outbox``)."""

    outbox: list[dict] = []

    def send(self, to, message, *, purpose="", template_id=None):
        LocMemSMSBackend.outbox.append({"to": to, "message": message, "purpose": purpose})


def get_sms_backend() -> BaseSMSBackend:
    return import_string(settings.SMS_BACKEND)()


def send_sms(to: str, message: str, *, purpose: str = "") -> None:
    get_sms_backend().send(to, message, purpose=purpose)
