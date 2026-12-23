"""Complaints: raised by the farmer, answered by staff, resolved, reopened within a window, closed.

Farmers are told about every public reply in the app, and by SMS when their complaint is resolved.
Staff can add internal notes that the farmer never sees.
"""

import hashlib
import logging
from datetime import timedelta

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer
from apps.farmers.services.documents import StoredFiles, prepare_upload
from apps.farmers.services.numbering import next_in_sequence
from apps.notifications import events
from apps.notifications.models import NotificationEvent
from apps.notifications.services import notify

from .models import FAQ, OPEN_STATUSES, Complaint, ComplaintAttachment, ComplaintMessage, ComplaintStatus, PortalContact

logger = logging.getLogger("sugarcane.support")
MAX_ATTACHMENTS = 3


def reopen_window() -> timedelta:
    return timedelta(days=getattr(settings, "COMPLAINT_REOPEN_DAYS", 15))


def _error(message: str, field: str | None = None, code: str = "validation_error", status_code: int = 400):
    return ServiceError(message, code=code, status_code=status_code, fields={field: [message]} if field else None)


def _label(user, farmer_side: bool) -> str:
    if farmer_side:
        return user.full_name
    return f"{user.full_name} ({user.role.name})"


def _attach(complaint: Complaint, message: ComplaintMessage | None, uploads: list, user) -> None:
    if len(uploads) + complaint.attachments.count() > MAX_ATTACHMENTS * 3:
        raise _error("Too many attachments on this complaint.", "files")
    for uploaded in uploads[:MAX_ATTACHMENTS]:
        content, content_type, ext, original = prepare_upload(uploaded, field="files")
        item = ComplaintAttachment(
            complaint=complaint,
            message=message,
            original_name=original,
            content_type=content_type,
            size=len(content),
            uploaded_by=user,
        )
        item.file.save(f"attachment{ext}", ContentFile(content), save=False)
        item.save()
        logger.info("complaint %s attachment sha256=%s", complaint.pk, hashlib.sha256(content).hexdigest())


def _notify_farmer(complaint: Complaint, title: str, text: str, resolved: bool = False) -> None:
    events.emit(
        NotificationEvent.COMPLAINT_RESOLVED if resolved else NotificationEvent.COMPLAINT_UPDATED,
        events.Message(title=title, body=text[0].upper() + text[1:], sms=text, values=[complaint.number]),
        [events.farmer_recipient(complaint.farmer, link=f"/farmer/help/complaints/{complaint.pk}")],
    )


# --------------------------------------------------------------------------- farmer side
def _check_links(farmer: Farmer, data: dict) -> None:
    delivery = data.get("delivery")
    if delivery is not None and delivery.farmer_id != farmer.pk:
        raise _error("This delivery is not yours.", "delivery", status_code=404)
    payment = data.get("payment")
    if payment is not None and payment.farmer_id != farmer.pk:
        raise _error("This payment is not yours.", "payment", status_code=404)


def create(user, farmer: Farmer, data: dict, uploads: list) -> Complaint:
    _check_links(farmer, data)
    if Complaint.objects.filter(farmer=farmer, status__in=OPEN_STATUSES).count() >= 10:
        raise _error(
            "You have 10 complaints still open. Wait for replies before raising more.", code="too_many", status_code=409
        )
    with StoredFiles(), transaction.atomic():
        now = timezone.now()
        complaint = Complaint.objects.create(
            number=f"CMP-{now.year}-{next_in_sequence(f'complaint-{now.year}'):06d}",
            farmer=farmer,
            category=data["category"],
            subject=" ".join(data["subject"].split())[:150],
            description=data["description"].strip(),
            delivery=data.get("delivery"),
            payment=data.get("payment"),
            last_activity_at=now,
        )
        message = ComplaintMessage.objects.create(
            complaint=complaint,
            author=user,
            author_label=_label(user, True),
            from_farmer=True,
            body=complaint.description,
        )
        _attach(complaint, message, uploads, user)
        audit.record(
            AuditAction.COMPLAINT_CREATED, actor=user, entity=complaint, changes={"category": complaint.category}
        )
    return complaint


def _lock(complaint: Complaint) -> Complaint:
    return Complaint.objects.select_for_update().select_related("farmer").get(pk=complaint.pk)


@transaction.atomic
def farmer_reply(user, complaint: Complaint, body: str, uploads: list) -> Complaint:
    complaint = _lock(complaint)
    if complaint.status == ComplaintStatus.CLOSED:
        raise _error(
            "This complaint is closed. Raise a new one if you still need help.", code="invalid_status", status_code=409
        )
    body = (body or "").strip()
    if not body and not uploads:
        raise _error("Write a message or attach a file.", "body")
    with StoredFiles():
        message = ComplaintMessage.objects.create(
            complaint=complaint, author=user, author_label=_label(user, True), from_farmer=True, body=body
        )
        _attach(complaint, message, uploads, user)
    complaint.last_activity_at = timezone.now()
    complaint.unread_by_staff = True
    complaint.save(update_fields=["last_activity_at", "unread_by_staff", "updated_at"])
    if complaint.assigned_to_id:
        transaction.on_commit(
            lambda: notify(
                complaint.assigned_to,
                f"Reply on {complaint.number}",
                body[:200],
                link=f"/support/{complaint.pk}",
            )
        )
    return complaint


@transaction.atomic
def farmer_reopen(user, complaint: Complaint, reason: str) -> Complaint:
    complaint = _lock(complaint)
    if complaint.status != ComplaintStatus.RESOLVED:
        raise _error("Only a resolved complaint can be reopened.", code="invalid_status", status_code=409)
    if complaint.resolved_at and timezone.now() - complaint.resolved_at > reopen_window():
        raise _error(
            f"It was resolved more than {reopen_window().days} days ago. Raise a new complaint instead.",
            code="reopen_expired",
            status_code=409,
        )
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise _error("Say what is still not right.", "reason")
    complaint.status = ComplaintStatus.OPEN
    complaint.resolved_at = None
    complaint.reopen_count += 1
    complaint.last_activity_at = timezone.now()
    complaint.unread_by_staff = True
    complaint.save()
    ComplaintMessage.objects.create(
        complaint=complaint,
        author=user,
        author_label=_label(user, True),
        from_farmer=True,
        body=reason,
        status_change=ComplaintStatus.OPEN,
    )
    audit.record(AuditAction.COMPLAINT_UPDATED, actor=user, entity=complaint, changes={"status": "REOPENED"})
    return complaint


@transaction.atomic
def farmer_close(user, complaint: Complaint) -> Complaint:
    complaint = _lock(complaint)
    if complaint.status == ComplaintStatus.CLOSED:
        raise _error("Already closed.", code="invalid_status", status_code=409)
    complaint.status = ComplaintStatus.CLOSED
    complaint.closed_at = timezone.now()
    complaint.last_activity_at = complaint.closed_at
    complaint.save()
    ComplaintMessage.objects.create(
        complaint=complaint,
        author=user,
        author_label=_label(user, True),
        from_farmer=True,
        body="Closed by the farmer.",
        status_change=ComplaintStatus.CLOSED,
    )
    audit.record(AuditAction.COMPLAINT_UPDATED, actor=user, entity=complaint, changes={"status": "CLOSED_BY_FARMER"})
    return complaint


# --------------------------------------------------------------------------- staff side
@transaction.atomic
def staff_update(
    actor,
    complaint: Complaint,
    *,
    body: str = "",
    internal: bool = False,
    status: str | None = None,
    assign_to=None,
    uploads: list | None = None,
) -> Complaint:
    complaint = _lock(complaint)
    if complaint.status == ComplaintStatus.CLOSED and status != ComplaintStatus.OPEN:
        raise _error("This complaint is closed.", code="invalid_status", status_code=409)
    body = (body or "").strip()
    changes = {}
    if status and status != complaint.status:
        if status == ComplaintStatus.RESOLVED and not body:
            raise _error("Tell the farmer how it was resolved.", "body")
        changes["status"] = {"from": complaint.status, "to": status}
        complaint.status = status
        now = timezone.now()
        if status == ComplaintStatus.RESOLVED:
            complaint.resolved_at = now
        if status == ComplaintStatus.CLOSED:
            complaint.closed_at = now
        if status in OPEN_STATUSES:
            complaint.closed_at = None
            complaint.resolved_at = None
    if assign_to is not None and assign_to.pk != complaint.assigned_to_id:
        changes["assigned_to"] = assign_to.full_name
        complaint.assigned_to = assign_to
    if not body and not changes and not uploads:
        raise _error("Write a reply, change the status or assign it.", "body")
    if body or uploads or changes.get("status"):
        with StoredFiles():
            message = ComplaintMessage.objects.create(
                complaint=complaint,
                author=actor,
                author_label=_label(actor, False),
                internal=internal,
                body=body,
                status_change=complaint.status if "status" in changes else "",
            )
            _attach(complaint, message, uploads or [], actor)
    complaint.last_activity_at = timezone.now()
    complaint.unread_by_staff = False
    if not internal and (body or "status" in changes):
        complaint.unread_by_farmer = True
    complaint.save()
    audit.record(
        AuditAction.COMPLAINT_UPDATED,
        actor=actor,
        entity=complaint,
        changes={**changes, "internal": internal, "replied": bool(body)},
    )
    if not internal and (body or "status" in changes):
        resolved = changes.get("status", {}).get("to") == ComplaintStatus.RESOLVED
        text = (
            f"complaint {complaint.number} is resolved: {body[:120]}"
            if resolved
            else f"new reply on complaint {complaint.number}."
        )
        _notify_farmer(complaint, f"Complaint {complaint.number}", text, resolved=resolved)
    return complaint


def close_stale_resolved() -> int:
    """Close complaints resolved longer ago than the reopen window (run daily)."""
    cutoff = timezone.now() - reopen_window()
    return Complaint.objects.filter(status=ComplaintStatus.RESOLVED, resolved_at__lt=cutoff).update(
        status=ComplaintStatus.CLOSED, closed_at=timezone.now()
    )


# --------------------------------------------------------------------------- help content
@transaction.atomic
def save_contact(actor, data: dict) -> PortalContact:
    contact = PortalContact.load()
    for key in ("phone", "alternate_phone", "email", "address", "office_hours", "notes"):
        if key in data:
            setattr(contact, key, (data[key] or "").strip())
    contact.updated_by = actor
    contact.save()
    audit.record(
        AuditAction.PORTAL_CONTENT_SAVED,
        actor=actor,
        entity_type="support.PortalContact",
        entity_id="1",
        changes={"section": "contact"},
    )
    return contact


@transaction.atomic
def save_faq(actor, data: dict, instance: FAQ | None = None) -> FAQ:
    faq = instance or FAQ()
    for key in ("question", "answer", "order", "is_active"):
        if key in data:
            setattr(faq, key, data[key].strip() if isinstance(data[key], str) else data[key])
    faq.save()
    audit.record(
        AuditAction.PORTAL_CONTENT_SAVED, actor=actor, entity=faq, changes={"section": "faq", "question": faq.question}
    )
    return faq
