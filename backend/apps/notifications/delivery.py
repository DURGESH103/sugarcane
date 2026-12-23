"""Sending one queued SMS or email (``NotificationDelivery``) and recording the outcome."""

from __future__ import annotations

import logging
import smtplib

from django.conf import settings
from django.core.mail import send_mail
from django.db.models import F
from django.utils import timezone

from .models import DeliveryChannel, DeliveryStatus, NotificationDelivery
from .sms import SMSError, get_sms_backend

logger = logging.getLogger("sugarcane.notifications")

SENT, RETRY, FAILED, SKIPPED = "sent", "retry", "failed", "skipped"


def max_attempts() -> int:
    return max(1, int(getattr(settings, "NOTIFICATION_MAX_ATTEMPTS", 3)))


def retry_delay(attempts: int) -> int:
    """Seconds before the next try: 1 min, 4 min, 16 min…, capped at one hour."""
    return min(60 * 4 ** max(0, attempts - 1), 3600)


def attempt(delivery_id: int) -> str:
    """Try once to send a queued message. Returns SENT, RETRY, FAILED or SKIPPED (not queued,
    or another worker claimed it first)."""
    current = NotificationDelivery.objects.filter(pk=delivery_id).values_list("status", "attempts").first()
    if current is None or current[0] != DeliveryStatus.QUEUED:
        return SKIPPED
    # Claim this try: only one worker wins the update for a given attempt count.
    claimed = NotificationDelivery.objects.filter(
        pk=delivery_id, status=DeliveryStatus.QUEUED, attempts=current[1]
    ).update(attempts=F("attempts") + 1)
    if not claimed:
        return SKIPPED
    item = NotificationDelivery.objects.get(pk=delivery_id)
    try:
        reference = _send(item)
    except SMSError as exc:
        return _failed(item, str(exc), permanent=exc.permanent)
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused) as exc:
        return _failed(item, f"The mail server refused the message ({exc.__class__.__name__}).", permanent=True)
    except (smtplib.SMTPException, OSError) as exc:
        return _failed(item, f"The mail server could not be used ({exc.__class__.__name__}).", permanent=False)
    except Exception as exc:  # noqa: BLE001 - unknown provider problem: log it, keep trying
        logger.exception("Unexpected error sending message %s", delivery_id)
        return _failed(item, f"Unexpected error ({exc.__class__.__name__}).", permanent=False)
    NotificationDelivery.objects.filter(pk=item.pk).update(
        status=DeliveryStatus.SENT, sent_at=timezone.now(), provider_reference=(reference or "")[:100], last_error=""
    )
    return SENT


def _send(item: NotificationDelivery) -> str:
    if item.channel == DeliveryChannel.SMS:
        return get_sms_backend().send(
            item.destination, item.body, purpose=item.event, values=list(item.template_values or [])
        )
    send_mail(item.subject, item.body, None, [item.destination])
    return ""


def _failed(item: NotificationDelivery, error: str, *, permanent: bool) -> str:
    final = permanent or item.attempts >= max_attempts()
    NotificationDelivery.objects.filter(pk=item.pk).update(
        status=DeliveryStatus.FAILED if final else DeliveryStatus.QUEUED, last_error=error[:300]
    )
    # Destination and error only; the message text can hold personal details.
    logger.warning(
        "%s message %s to %s failed (try %s): %s", item.channel, item.pk, item.destination, item.attempts, error
    )
    return FAILED if final else RETRY


def retry_failed(item: NotificationDelivery) -> NotificationDelivery:
    """Administrator action: queue a failed message again with a fresh set of tries."""
    NotificationDelivery.objects.filter(pk=item.pk, status=DeliveryStatus.FAILED).update(
        status=DeliveryStatus.QUEUED, attempts=0, last_error=""
    )
    item.refresh_from_db()
    return item
