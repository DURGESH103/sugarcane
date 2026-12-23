"""SMS delivery adapters, selected with ``SMS_BACKEND``.

Development: ``ConsoleSMSBackend`` (server log) or ``FileSMSBackend`` (a JSON-lines file).
Production in India: ``MSG91SMSBackend``. Indian operators deliver only DLT-registered
templates, so every message is sent as a template id plus its variable values; the ids come
from ``MSG91_TEMPLATES`` (purpose → template id) in the environment, never from the code.
"""

import json
import logging
import urllib.error
import urllib.request

from django.conf import settings
from django.utils import timezone
from django.utils.module_loading import import_string

logger = logging.getLogger("sugarcane.sms")


class SMSError(Exception):
    """The provider refused or could not be reached. The message says why, without secrets.

    ``permanent`` errors (no key, no template, a refused request) are not retried."""

    def __init__(self, message: str, *, permanent: bool = False):
        super().__init__(message)
        self.permanent = permanent


class BaseSMSBackend:
    def send(self, to: str, message: str, *, purpose: str = "", values: list[str] | None = None) -> str:
        """Send one SMS. ``values`` fill the provider's registered template for ``purpose``.
        Returns the provider's message reference (empty when there is none)."""
        raise NotImplementedError


class ConsoleSMSBackend(BaseSMSBackend):
    """Development only: writes the message to the server log instead of sending it."""

    def send(self, to, message, *, purpose="", values=None):
        logger.warning("[DEV SMS] to=%s purpose=%s message=%s", to, purpose, message)
        return ""


class FileSMSBackend(BaseSMSBackend):
    """Development / end-to-end tests only: appends each message as a JSON line to ``SMS_FILE_PATH``.

    Lets automated browser tests read a one-time code the way a phone would receive it,
    without any API that exposes codes.
    """

    def send(self, to, message, *, purpose="", values=None):
        line = json.dumps({"to": to, "purpose": purpose, "message": message, "sent_at": timezone.now().isoformat()})
        with open(settings.SMS_FILE_PATH, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        return ""


class LocMemSMSBackend(BaseSMSBackend):
    """Test backend: keeps messages in memory (``LocMemSMSBackend.outbox``)."""

    outbox: list[dict] = []

    #: Set to an exception to make the next sends fail (tests of retries and failures).
    fail_with: Exception | None = None

    def send(self, to, message, *, purpose="", values=None):
        if LocMemSMSBackend.fail_with is not None:
            raise LocMemSMSBackend.fail_with
        LocMemSMSBackend.outbox.append({"to": to, "message": message, "purpose": purpose, "values": values or []})
        return f"locmem-{len(LocMemSMSBackend.outbox)}"


class MSG91SMSBackend(BaseSMSBackend):
    """MSG91 Flow API (https://docs.msg91.com). Needs ``MSG91_AUTH_KEY`` and, for every purpose
    that is sent, a DLT-approved template in ``MSG91_TEMPLATES`` whose variables are named
    ``var1``, ``var2``… in the order of ``values``. ``MSG91_SENDER_ID`` is optional (the flow's own
    sender is used otherwise)."""

    url = "https://control.msg91.com/api/v5/flow/"
    timeout = 10

    def send(self, to, message, *, purpose="", values=None):
        key = getattr(settings, "MSG91_AUTH_KEY", "")
        if not key:
            raise SMSError("MSG91 is selected but MSG91_AUTH_KEY is not set.", permanent=True)
        template = (getattr(settings, "MSG91_TEMPLATES", {}) or {}).get(purpose)
        if not template:
            raise SMSError(f"No MSG91 template is configured for {purpose or 'this message'}.", permanent=True)
        digits = "".join(ch for ch in to if ch.isdigit())[-10:]
        recipient = {"mobiles": f"91{digits}"}
        recipient.update({f"var{i}": str(v) for i, v in enumerate(values or [message], start=1)})
        body = {"template_id": template, "short_url": "0", "recipients": [recipient]}
        if getattr(settings, "MSG91_SENDER_ID", ""):
            body["sender"] = settings.MSG91_SENDER_ID
        request = urllib.request.Request(  # noqa: S310 - fixed https URL
            self.url,
            data=json.dumps(body).encode("utf-8"),
            headers={"authkey": key, "Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:  # noqa: S310 (fixed https URL)
                reply = json.loads(response.read().decode("utf-8") or "{}")
        except urllib.error.HTTPError as exc:
            # 4xx: the request itself is wrong (key, template, number) and will not succeed on retry.
            raise SMSError(f"MSG91 refused the message (HTTP {exc.code}).", permanent=exc.code < 500) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise SMSError("MSG91 could not be reached.") from exc
        except ValueError as exc:
            raise SMSError("MSG91 sent an unreadable reply.") from exc
        if str(reply.get("type", "")).lower() != "success":
            # MSG91 explains in "message"; it never echoes the auth key.
            reason = str(reply.get("message", "unknown reason"))[:150]
            raise SMSError(f"MSG91 did not accept the message: {reason}", permanent=True)
        return str(reply.get("request_id") or reply.get("message") or "")[:100]


def get_sms_backend() -> BaseSMSBackend:
    return import_string(settings.SMS_BACKEND)()


def send_sms(to: str, message: str, *, purpose: str = "", values: list[str] | None = None) -> str:
    """Send now (sign-in codes). Event messages go through ``events.dispatch`` and a background task."""
    return get_sms_backend().send(to, message, purpose=purpose, values=values)
