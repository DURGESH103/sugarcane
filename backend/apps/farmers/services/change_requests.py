"""Profile change requests: the farmer asks, staff review, the existing services apply the change.

Fields that change only through a request: name, relation, father's/husband's name, mobile, date of
birth, gender, village, address, PIN code and bank details. A bank change has to be verified again.
"""

import logging

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core import crypto
from apps.core.exceptions import ServiceError
from apps.notifications import events
from apps.notifications.models import NotificationEvent

from ..models import ChangeRequestStatus, DocumentType, Farmer, FarmerStatus, ProfileChangeRequest
from . import documents, lifecycle
from .numbering import next_in_sequence

logger = logging.getLogger("sugarcane.farmers")

PERSONAL_FIELDS = (
    "full_name",
    "relation_type",
    "relative_name",
    "mobile",
    "date_of_birth",
    "gender",
    "village",
    "address_line",
    "pincode",
)
BANK_FIELDS = ("account_holder_name", "account_number", "ifsc", "bank_name", "branch_name")


def _plain(value):
    if hasattr(value, "pk"):
        return value.pk
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def _number() -> str:
    year = timezone.localdate().year
    return f"PCR-{year}-{next_in_sequence(f'change-request-{year}'):06d}"


def create(user, farmer: Farmer, personal: dict, bank: dict | None, reason: str, uploaded=None) -> ProfileChangeRequest:
    if farmer.status == FarmerStatus.REJECTED:
        raise ServiceError("A rejected registration cannot be changed.", code="invalid_status", status_code=409)
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise ServiceError(
            "Say why the details should change.",
            code="validation_error",
            fields={"reason": ["Say why the details should change."]},
        )
    changes = {}
    current = {}
    for key in PERSONAL_FIELDS:
        if key in personal and _plain(personal[key]) != _plain(getattr(farmer, key)):
            changes[key] = _plain(personal[key])
            current[key] = _plain(getattr(farmer, key))
    bank_details = {}
    encrypted = ""
    if bank:
        existing = getattr(farmer, "bank_account", None)
        bank_details = {k: bank[k] for k in BANK_FIELDS if k != "account_number" and k in bank}
        bank_details["last4"] = bank["account_number"][-4:]
        encrypted = crypto.encrypt(bank["account_number"])
        if existing:
            current["bank"] = {
                "account_holder_name": existing.account_holder_name,
                "last4": existing.account_last4,
                "ifsc": existing.ifsc,
                "bank_name": existing.bank_name,
            }
    if not changes and not bank_details:
        raise ServiceError(
            "Nothing would change: the new values are the same as the current ones.", code="validation_error"
        )
    with documents.StoredFiles(), transaction.atomic():
        document = (
            documents.store(farmer, DocumentType.OTHER, uploaded, actor=user, field="document") if uploaded else None
        )
        request = ProfileChangeRequest(
            number=_number(),
            farmer=farmer,
            changes=changes,
            current=current,
            bank_details=bank_details,
            bank_account_encrypted=encrypted,
            reason=reason[:500],
            document=document,
            pending_key=farmer.pk,
            requested_by=user,
        )
        try:
            with transaction.atomic():
                request.save()
        except IntegrityError as exc:
            raise ServiceError(
                "You already have a change request waiting for review. Cancel it or wait for the decision.",
                code="duplicate_request",
                status_code=409,
            ) from exc
        audit.record(
            AuditAction.CHANGE_REQUESTED,
            actor=user,
            entity=farmer,
            changes={"request": request.number, "fields": sorted(changes) + (["bank"] if bank_details else [])},
        )
    return request


def _lock(request: ProfileChangeRequest) -> ProfileChangeRequest:
    request = ProfileChangeRequest.objects.select_for_update().select_related("farmer").get(pk=request.pk)
    if request.status != ChangeRequestStatus.PENDING:
        raise ServiceError("This request has already been decided.", code="invalid_status", status_code=409)
    return request


def _tell(request: ProfileChangeRequest, text: str, approved: bool) -> None:
    events.emit(
        NotificationEvent.CHANGE_REQUEST_DECIDED,
        events.Message(
            title="Profile change request",
            body=text[0].upper() + text[1:],
            sms=text,
            values=[request.number, "approved" if approved else "not approved"],
        ),
        [events.farmer_recipient(request.farmer, link="/farmer/record")],
    )


@transaction.atomic
def approve(actor, request: ProfileChangeRequest, remarks: str = "") -> ProfileChangeRequest:
    from apps.locations.models import Village

    request = _lock(request)
    farmer = request.farmer
    personal = dict(request.changes)
    if "village" in personal:
        personal["village"] = Village.objects.get(pk=personal["village"])
    if "date_of_birth" in personal and personal["date_of_birth"]:
        from datetime import date

        personal["date_of_birth"] = date.fromisoformat(personal["date_of_birth"])
    if personal:
        lifecycle.update_farmer(actor, farmer, personal)
    if request.bank_details:
        bank = {k: v for k, v in request.bank_details.items() if k != "last4"}
        bank["account_number"] = crypto.decrypt(request.bank_account_encrypted)
        lifecycle.update_bank_account(actor, farmer, bank)  # must be verified again by staff
    request.status = ChangeRequestStatus.APPROVED
    request.pending_key = None
    request.decided_by = actor
    request.decided_at = timezone.now()
    request.decision_remarks = (remarks or "").strip()[:500]
    request.save()
    audit.record(AuditAction.CHANGE_APPROVED, actor=actor, entity=farmer, changes={"request": request.number})
    _tell(request, f"your change request {request.number} was approved and your details are updated.", True)
    return request


@transaction.atomic
def reject(actor, request: ProfileChangeRequest, reason: str) -> ProfileChangeRequest:
    request = _lock(request)
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise ServiceError(
            "Give a reason the farmer will understand.", code="validation_error", fields={"reason": ["Give a reason."]}
        )
    request.status = ChangeRequestStatus.REJECTED
    request.pending_key = None
    request.decided_by = actor
    request.decided_at = timezone.now()
    request.decision_remarks = reason[:500]
    request.save()
    audit.record(
        AuditAction.CHANGE_REJECTED,
        actor=actor,
        entity=request.farmer,
        changes={"request": request.number, "reason": reason},
    )
    _tell(request, f"your change request {request.number} was not approved: {reason}", False)
    return request


@transaction.atomic
def cancel(user, request: ProfileChangeRequest) -> ProfileChangeRequest:
    request = _lock(request)
    request.status = ChangeRequestStatus.CANCELLED
    request.pending_key = None
    request.save()
    audit.record(AuditAction.CHANGE_CANCELLED, actor=user, entity=request.farmer, changes={"request": request.number})
    return request
