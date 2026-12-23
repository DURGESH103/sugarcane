"""Business events → in-app notices, SMS and email.

Callers say *what happened* (``emit``) and to whom; this module decides the channels:

* an in-app notice is always created for every recipient that has an account;
* SMS and email follow the administrator's choice for the event (``NotificationSetting``),
  or the built-in default below when the administrator has not chosen;
* SMS goes to farmers only (staff are told in the app and, if they have an address, by email);
* outside messages are written to ``NotificationDelivery`` and sent by a background task, so
  a slow or failing provider never slows down or undoes the action that caused them.

Everything runs after the surrounding transaction commits: a rolled-back action tells nobody.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

from django.db import transaction

from .models import (
    DeliveryChannel,
    NotificationCategory,
    NotificationDelivery,
    NotificationEvent,
    NotificationSetting,
)
from .services import notify

logger = logging.getLogger("sugarcane.notifications")

E = NotificationEvent


@dataclass(frozen=True)
class EventSpec:
    category: str
    sms: bool  # built-in default for SMS
    email: bool  # built-in default for email
    description: str


EVENTS: dict[str, EventSpec] = {
    E.REGISTRATION_SUBMITTED: EventSpec(
        NotificationCategory.FARMER, True, True, "A farmer's registration is received (farmer and registration staff)."
    ),
    E.REGISTRATION_APPROVED: EventSpec(
        NotificationCategory.FARMER, True, True, "A registration is approved and the Farmer ID issued."
    ),
    E.REGISTRATION_REJECTED: EventSpec(
        NotificationCategory.FARMER, True, True, "A registration is rejected, with the reason."
    ),
    E.DELIVERY_RECORDED: EventSpec(
        NotificationCategory.DELIVERY, False, False, "A cane delivery is recorded at the gate."
    ),
    E.DELIVERY_WEIGHED: EventSpec(
        NotificationCategory.DELIVERY, True, True, "A delivery's weighment is confirmed (net weight and slip)."
    ),
    E.PAYMENT_APPROVED: EventSpec(
        NotificationCategory.PAYMENT, False, True, "A payment to a farmer is approved for release."
    ),
    E.PAYMENT_PAID: EventSpec(
        NotificationCategory.PAYMENT, True, True, "A payment is recorded as paid (amount and bank reference)."
    ),
    E.PAYMENT_FAILED: EventSpec(
        NotificationCategory.PAYMENT, True, True, "A payment failed (farmer and accounts staff)."
    ),
    E.COMPLAINT_UPDATED: EventSpec(
        NotificationCategory.SUPPORT, False, True, "Staff reply to a complaint or change its status."
    ),
    E.COMPLAINT_RESOLVED: EventSpec(NotificationCategory.SUPPORT, True, True, "A complaint is marked resolved."),
    E.CHANGE_REQUEST_DECIDED: EventSpec(
        NotificationCategory.FARMER, True, True, "A farmer's profile change request is approved or rejected."
    ),
}
assert set(EVENTS) == set(NotificationEvent.values), "every event needs a spec"


def channels(event: str) -> tuple[bool, bool]:
    """(sms, email) currently switched on for ``event``."""
    row = NotificationSetting.objects.filter(event=event).only("sms_enabled", "email_enabled").first()
    if row is not None:
        return row.sms_enabled, row.email_enabled
    spec = EVENTS[event]
    return spec.sms, spec.email


@dataclass
class Recipient:
    user: object | None = None  # accounts.User; None for a farmer without portal access
    mobile: str = ""  # only farmers get SMS
    email: str = ""
    link: str = ""  # in-app route for this person (farmer and staff screens differ)


def farmer_recipient(farmer, link: str = "") -> Recipient:
    user = farmer.user if farmer.user_id else None
    email = farmer.email or (user.email if user is not None else "")
    return Recipient(user=user, mobile=farmer.mobile, email=email or "", link=link)


def staff_with(permission: str, link: str = "") -> list[Recipient]:
    """Active staff who hold ``permission`` (role grant or override, minus denials)."""
    from django.db.models import Q

    from apps.accounts.constants import OverrideEffect, Portal, RoleCode
    from apps.accounts.models import User

    candidates = (
        User.objects.filter(is_active=True)
        .exclude(role__portal=Portal.FARMER)
        .filter(
            Q(role__code=RoleCode.SUPER_ADMIN)
            | Q(role__role_permissions__permission__code=permission)
            | Q(permission_overrides__permission__code=permission, permission_overrides__effect=OverrideEffect.ALLOW)
        )
        .select_related("role")
        .distinct()
    )
    return [Recipient(user=u, email=u.email or "", link=link) for u in candidates if u.has_app_permission(permission)]


@dataclass
class Message:
    title: str  # in-app title and email subject
    body: str  # in-app body and email text
    sms: str = ""  # SMS text (farmers); empty → no SMS for this message
    #: Values for the provider's DLT template for this event, in the template's order.
    values: list[str] = field(default_factory=list)


def emit(event: str, message: Message, recipients: list[Recipient]) -> None:
    """Tell ``recipients`` about ``event`` once the current transaction commits."""
    transaction.on_commit(lambda: _emit_now(event, message, recipients))


def _emit_now(event: str, message: Message, recipients: list[Recipient]) -> None:
    try:
        spec = EVENTS[event]
        sms_on, email_on = channels(event)
        queued: list[int] = []
        seen_users: set[int] = set()
        for person in recipients:
            if person.user is not None:
                if person.user.pk in seen_users:
                    continue
                seen_users.add(person.user.pk)
                notify(person.user, message.title, message.body, category=spec.category, link=person.link)
            if sms_on and message.sms and person.mobile:
                queued.append(
                    NotificationDelivery.objects.create(
                        event=event,
                        channel=DeliveryChannel.SMS,
                        user=person.user,
                        destination=person.mobile,
                        body=f"SugarCane Connect: {message.sms}"[:2000],
                        template_values=[str(v) for v in message.values],
                    ).pk
                )
            if email_on and person.email:
                queued.append(
                    NotificationDelivery.objects.create(
                        event=event,
                        channel=DeliveryChannel.EMAIL,
                        user=person.user,
                        destination=person.email,
                        subject=f"SugarCane Connect: {message.title}"[:200],
                        body=message.body[:2000],
                    ).pk
                )
    except Exception:  # a messaging problem must never surface as a failed business action
        logger.exception("Could not record notifications for %s", event)
        return
    for pk in queued:
        enqueue(pk)


def enqueue(delivery_id: int) -> None:
    """Hand one message to the background worker. If the queue is down the message stays
    QUEUED and ``manage.py send_notifications`` (scheduled) sends it later."""
    from .tasks import deliver

    try:
        deliver.delay(delivery_id)
    except Exception:  # noqa: BLE001 - broker unreachable (kombu raises several types)
        logger.warning("Task queue unavailable; message %s left queued for send_notifications", delivery_id)
