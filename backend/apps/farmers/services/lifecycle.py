"""Farmer lifecycle: create, edit, review, approve/reject, suspend/reactivate.

PENDING ──verify──► VERIFIED ──approve──► APPROVED ⇄ SUSPENDED
   └────────── reject ───────┴──────────► REJECTED
"""

import logging

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.accounts.constants import Perm, RoleCode
from apps.accounts.models import Role, User
from apps.accounts.tokens import revoke_all_refresh_tokens
from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.notifications import events
from apps.notifications.models import NotificationEvent

from ..models import (
    OPEN_STATUSES,
    REQUIRED_DOCUMENTS,
    DocumentStatus,
    Farmer,
    FarmerStatus,
    RegistrationSource,
)
from ..validators import name_key
from . import bank as bank_service
from . import documents, duplicates, history, numbering

logger = logging.getLogger("sugarcane.farmers")

PROFILE_FIELDS = (
    "full_name",
    "relation_type",
    "relative_name",
    "mobile",
    "email",
    "date_of_birth",
    "gender",
    "address_line",
    "village",
    "pincode",
)
# Address, PIN code and other verified details change through a profile change request.
SELF_EDITABLE_FIELDS = ("email",)


def _invalid_status(farmer: Farmer, action: str) -> ServiceError:
    return ServiceError(
        f"A farmer with status '{farmer.get_status_display()}' cannot be {action}.",
        code="invalid_status",
        status_code=409,
    )


def _require_reason(text: str, what: str) -> str:
    text = (text or "").strip()
    if len(text) < 5:
        raise ServiceError(
            f"Give a reason for the {what}.",
            code="validation_error",
            fields={"reason": [f"Give a reason for the {what}."]},
        )
    return text[:500]


def _lock(farmer: Farmer) -> Farmer:
    return Farmer.objects.select_for_update().get(pk=farmer.pk)


def _tell_farmer(farmer: Farmer, event: str, message: events.Message, link: str = "/farmer") -> None:
    """In-app notice, SMS and email as configured for ``event``, after the decision is saved."""
    events.emit(event, message, [events.farmer_recipient(farmer, link=link)])


def _value_for_audit(value):
    if hasattr(value, "pk"):
        return value.pk
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


# --------------------------------------------------------------------------- creation
def create_farmer(
    actor: User | None,
    data: dict,
    bank_data: dict,
    *,
    source: str,
    uploads: dict | None = None,
    is_mobile_verified: bool = False,
    approve_now: bool = False,
    farmer_code: str | None = None,
) -> Farmer:
    """Create a registration. ``uploads`` maps document type to an uploaded file."""
    # Imports are approved by design: the farmers.import permission (checked by the view) covers that.
    can_approve = actor is not None and actor.has_app_permission(Perm.FARMERS_APPROVE)
    if approve_now and source != RegistrationSource.IMPORT and not can_approve:
        raise ServiceError("You cannot approve farmers.", code="permission_denied", status_code=403)
    with documents.StoredFiles(), transaction.atomic():
        duplicates.ensure_mobile_available(data["mobile"])
        now = timezone.now()
        farmer = Farmer(
            application_ref=numbering.next_application_ref(),
            source=source,
            status=FarmerStatus.PENDING,
            registered_at=now,
            is_mobile_verified=is_mobile_verified,
            created_by=actor,
            updated_by=actor,
            **{key: data[key] for key in PROFILE_FIELDS if key in data},
        )
        farmer.email = (farmer.email or "").lower()
        farmer.name_key = name_key(farmer.full_name)
        farmer.active_mobile = farmer.mobile
        duplicates.refresh_possible_duplicates(farmer)
        farmer.save()
        bank_service.set_bank_account(farmer, bank_data, actor, verified=approve_now)
        for doc_type, uploaded in (uploads or {}).items():
            documents.store(farmer, doc_type, uploaded, actor=actor, field=f"doc_{doc_type}")
        history.record(farmer, "", FarmerStatus.PENDING, actor, _creation_remark(source))
        audit.record(
            AuditAction.FARMER_REGISTERED if source == RegistrationSource.SELF else AuditAction.FARMER_CREATED,
            actor=actor,
            entity=farmer,
            changes={
                "application_ref": farmer.application_ref,
                "source": source,
                "village": farmer.village_id,
                "documents": sorted((uploads or {}).keys()),
                "possible_duplicates": farmer.possible_duplicate_ids,
            },
        )
        if approve_now:
            if farmer_code:
                farmer.farmer_code = farmer_code
                numbering.reserve_imported_code(farmer_code)
            remark = (
                "Imported as an approved farmer." if source == RegistrationSource.IMPORT else "Approved when added."
            )
            farmer = _approve(farmer, actor, remark, notify_farmer=source != RegistrationSource.IMPORT)
    if source == RegistrationSource.SELF:
        _tell_farmer(
            farmer,
            NotificationEvent.REGISTRATION_SUBMITTED,
            events.Message(
                title="Registration received",
                body=f"Your registration {farmer.application_ref} has been received and will be reviewed.",
                sms=f"your registration {farmer.application_ref} has been received and will be reviewed. "
                "You will get an SMS when it is approved.",
                values=[farmer.application_ref],
            ),
        )
        events.emit(
            NotificationEvent.REGISTRATION_SUBMITTED,
            events.Message(
                title="New farmer registration",
                body=f"{farmer.full_name} ({farmer.application_ref}) registered online and is waiting for review.",
            ),
            events.staff_with(Perm.FARMERS_VERIFY, link=f"/farmers/{farmer.pk}"),
        )
    return farmer


def _creation_remark(source: str) -> str:
    return {
        RegistrationSource.SELF: "Submitted by the farmer.",
        RegistrationSource.STAFF: "Added by factory staff.",
        RegistrationSource.IMPORT: "Imported from a file.",
    }[source]


# --------------------------------------------------------------------------- editing
@transaction.atomic
def update_farmer(actor: User, farmer: Farmer, data: dict) -> Farmer:
    farmer = _lock(farmer)
    if farmer.status == FarmerStatus.REJECTED:
        raise _invalid_status(farmer, "edited")
    changes = {}
    for key in PROFILE_FIELDS:
        if key in data and getattr(farmer, key) != data[key]:
            changes[key] = {"from": _value_for_audit(getattr(farmer, key)), "to": _value_for_audit(data[key])}
            setattr(farmer, key, data[key])
    if not changes:
        return farmer
    if "mobile" in changes:
        duplicates.ensure_mobile_available(farmer.mobile, exclude_farmer=farmer)
        farmer.active_mobile = farmer.mobile
        farmer.is_mobile_verified = False
        _move_account_mobile(farmer)
    farmer.email = (farmer.email or "").lower()
    farmer.name_key = name_key(farmer.full_name)
    duplicates.refresh_possible_duplicates(farmer)
    farmer.updated_by = actor
    farmer.save()
    if farmer.user_id and ("full_name" in changes):
        User.objects.filter(pk=farmer.user_id).update(full_name=farmer.full_name)
    audit.record(AuditAction.FARMER_UPDATED, actor=actor, entity=farmer, changes=changes)
    _back_to_review_if_verified(farmer, actor, "Details changed after verification.")
    return farmer


def _move_account_mobile(farmer: Farmer) -> None:
    """Farmers sign in with their mobile number, so the account follows the record."""
    if not farmer.user_id:
        return
    user = User.objects.get(pk=farmer.user_id)
    user.mobile = farmer.mobile
    user.username = farmer.mobile
    user.is_mobile_verified = False
    user.token_version = F("token_version") + 1
    user.save(update_fields=["mobile", "username", "is_mobile_verified", "token_version", "updated_at"])
    revoke_all_refresh_tokens(user)


def _back_to_review_if_verified(farmer: Farmer, actor, remark: str) -> None:
    if farmer.status == FarmerStatus.VERIFIED:
        history.change_status(farmer, FarmerStatus.PENDING, actor, remark, verified_by=None, verified_at=None)


@transaction.atomic
def update_bank_account(actor: User, farmer: Farmer, bank_data: dict) -> Farmer:
    farmer = _lock(farmer)
    if farmer.status == FarmerStatus.REJECTED:
        raise _invalid_status(farmer, "edited")
    bank_service.set_bank_account(farmer, bank_data, actor, verified=False)
    _back_to_review_if_verified(farmer, actor, "Bank details changed after verification.")
    return farmer


@transaction.atomic
def verify_bank_account(actor: User, farmer: Farmer) -> Farmer:
    farmer = _lock(farmer)
    if not hasattr(farmer, "bank_account"):
        raise ServiceError("This farmer has no bank details yet.", code="no_bank_account", status_code=409)
    bank_service.verify_bank_account(farmer, actor)
    return farmer


@transaction.atomic
def update_own_profile(user: User, data: dict) -> Farmer:
    farmer = _lock(user.farmer_profile)
    changes = {}
    for key in SELF_EDITABLE_FIELDS:
        if key in data and getattr(farmer, key) != data[key]:
            changes[key] = {"from": getattr(farmer, key), "to": data[key]}
            setattr(farmer, key, data[key])
    if changes:
        farmer.email = (farmer.email or "").lower()
        farmer.save(update_fields=[*changes.keys(), "updated_at"])
        audit.record(AuditAction.FARMER_UPDATED, actor=user, entity=farmer, changes=changes)
    return farmer


# --------------------------------------------------------------------------- review
def outstanding_requirements(farmer: Farmer) -> list[dict]:
    """What still blocks verification/approval, for both enforcement and the review checklist."""
    items = []
    verified_types = set(farmer.documents.filter(status=DocumentStatus.VERIFIED).values_list("doc_type", flat=True))
    for doc_type in REQUIRED_DOCUMENTS:
        if doc_type not in verified_types:
            label = doc_type.label
            items.append({"code": f"document_{doc_type.lower()}", "message": f"{label} has not been verified."})
    bank = getattr(farmer, "bank_account", None)
    if bank is None:
        items.append({"code": "bank_missing", "message": "Bank details are missing."})
    elif not bank.is_verified:
        items.append({"code": "bank_unverified", "message": "Bank details have not been verified."})
    if farmer.has_unreviewed_duplicates:
        items.append({"code": "duplicates", "message": "Possible duplicate farmers have not been reviewed."})
    return items


def _ensure_ready(farmer: Farmer, action: str) -> None:
    items = outstanding_requirements(farmer)
    if items:
        raise ServiceError(
            f"This registration cannot be {action} yet: " + " ".join(item["message"] for item in items),
            code="not_ready",
            status_code=409,
            fields={"requirements": [item["message"] for item in items]},
        )


@transaction.atomic
def clear_duplicates(actor: User, farmer: Farmer, remark: str) -> Farmer:
    farmer = _lock(farmer)
    remark = (remark or "").strip()
    if len(remark) < 5:
        raise ServiceError(
            "Explain why these are different people.",
            code="validation_error",
            fields={"remark": ["Explain why these are different people."]},
        )
    duplicates.refresh_possible_duplicates(farmer)
    farmer.duplicates_cleared_ids = list(farmer.possible_duplicate_ids)
    farmer.duplicates_cleared_by = actor
    farmer.duplicates_cleared_at = timezone.now()
    farmer.duplicates_remark = remark[:500]
    farmer.save()
    audit.record(
        AuditAction.FARMER_DUPLICATES_CLEARED,
        actor=actor,
        entity=farmer,
        changes={"matches": farmer.duplicates_cleared_ids, "remark": farmer.duplicates_remark},
    )
    return farmer


@transaction.atomic
def verify(actor: User, farmer: Farmer, remarks: str = "") -> Farmer:
    farmer = _lock(farmer)
    if farmer.status != FarmerStatus.PENDING:
        raise _invalid_status(farmer, "verified")
    duplicates.refresh_possible_duplicates(farmer)
    _ensure_ready(farmer, "verified")
    history.change_status(
        farmer,
        FarmerStatus.VERIFIED,
        actor,
        remarks or "Details and documents checked.",
        verified_by=actor,
        verified_at=timezone.now(),
    )
    audit.record(AuditAction.FARMER_VERIFIED, actor=actor, entity=farmer, changes={"remarks": remarks})
    return farmer


@transaction.atomic
def approve(actor: User, farmer: Farmer, remarks: str = "") -> Farmer:
    farmer = _lock(farmer)
    if farmer.status != FarmerStatus.VERIFIED:
        raise _invalid_status(farmer, "approved")
    duplicates.refresh_possible_duplicates(farmer)
    _ensure_ready(farmer, "approved")
    return _approve(farmer, actor, remarks or "Registration approved.")


def _approve(farmer: Farmer, actor: User, remarks: str, *, notify_farmer: bool = True) -> Farmer:
    if not farmer.farmer_code:
        farmer.farmer_code = numbering.next_farmer_code()
    user = _grant_portal_access(farmer, actor)
    history.change_status(
        farmer,
        FarmerStatus.APPROVED,
        actor,
        remarks,
        user=user,
        decided_by=actor,
        decided_at=timezone.now(),
        status_reason="",
    )
    audit.record(
        AuditAction.FARMER_APPROVED,
        actor=actor,
        entity=farmer,
        changes={"farmer_code": farmer.farmer_code, "user": user.pk, "remarks": remarks},
    )
    if notify_farmer:
        message = (
            f"your registration is approved. Your Farmer ID is {farmer.farmer_code}. "
            "Sign in to the farmer portal with your mobile number and an SMS code."
        )
        _tell_farmer(
            farmer,
            NotificationEvent.REGISTRATION_APPROVED,
            events.Message(
                title="Registration approved",
                body=f"Welcome! Your registration is approved and your Farmer ID is {farmer.farmer_code}.",
                sms=message,
                values=[farmer.farmer_code],
            ),
        )
    return farmer


def _grant_portal_access(farmer: Farmer, actor: User) -> User:
    if farmer.user_id:
        user = User.objects.get(pk=farmer.user_id)
        if not user.is_active:
            user.is_active = True
            user.deactivated_at = None
            user.save(update_fields=["is_active", "deactivated_at", "updated_at"])
        return user
    orphan = User.objects.filter(duplicates.unlinked_farmer_accounts(), mobile=farmer.mobile).first()
    if orphan is not None:
        # Reuse the farmer's existing account rather than creating a second one.
        orphan.full_name = farmer.full_name
        orphan.is_active = True
        orphan.deactivated_at = None
        orphan.save(update_fields=["full_name", "is_active", "deactivated_at", "updated_at"])
        return orphan
    if User.objects.filter(mobile=farmer.mobile).exists() or User.objects.filter(username=farmer.mobile).exists():
        raise ServiceError(
            "Another account already uses this mobile number. Change the farmer's mobile number first.",
            code="duplicate",
            status_code=409,
            fields={"mobile": ["Another account already uses this mobile number."]},
        )
    email = farmer.email or None
    if email and User.objects.filter(email__iexact=email).exists():
        email = None  # an email shared with another account is kept on the farmer record only
    user = User(
        username=farmer.mobile,
        full_name=farmer.full_name,
        mobile=farmer.mobile,
        email=email,
        role=Role.objects.get(code=RoleCode.FARMER),
        is_mobile_verified=farmer.is_mobile_verified,
        created_by=actor if getattr(actor, "pk", None) else None,
    )
    user.set_unusable_password()  # farmers sign in with an SMS code, or set a password via "forgot password"
    user.save()
    return user


@transaction.atomic
def reject(actor: User, farmer: Farmer, reason: str) -> Farmer:
    farmer = _lock(farmer)
    if farmer.status not in OPEN_STATUSES:
        raise _invalid_status(farmer, "rejected")
    reason = _require_reason(reason, "rejection")
    history.change_status(
        farmer, FarmerStatus.REJECTED, actor, reason, decided_by=actor, decided_at=timezone.now(), status_reason=reason
    )
    audit.record(AuditAction.FARMER_REJECTED, actor=actor, entity=farmer, changes={"reason": reason})
    _tell_farmer(
        farmer,
        NotificationEvent.REGISTRATION_REJECTED,
        events.Message(
            title="Registration not approved",
            body=f"Registration {farmer.application_ref} was not approved. Reason: {reason}",
            sms=f"registration {farmer.application_ref} was not approved. Reason: {reason[:120]}. "
            "Please contact the factory office.",
            values=[farmer.application_ref, reason[:120]],
        ),
        link="",
    )
    return farmer


@transaction.atomic
def suspend(actor: User, farmer: Farmer, reason: str) -> Farmer:
    farmer = _lock(farmer)
    if farmer.status != FarmerStatus.APPROVED:
        raise _invalid_status(farmer, "suspended")
    reason = _require_reason(reason, "suspension")
    history.change_status(farmer, FarmerStatus.SUSPENDED, actor, reason, status_reason=reason)
    if farmer.user_id:
        User.objects.filter(pk=farmer.user_id).update(
            is_active=False, deactivated_at=timezone.now(), token_version=F("token_version") + 1
        )
        revoke_all_refresh_tokens(User.objects.get(pk=farmer.user_id))
    audit.record(AuditAction.FARMER_SUSPENDED, actor=actor, entity=farmer, changes={"reason": reason})
    return farmer


@transaction.atomic
def reactivate(actor: User, farmer: Farmer, remarks: str = "") -> Farmer:
    farmer = _lock(farmer)
    if farmer.status != FarmerStatus.SUSPENDED:
        raise _invalid_status(farmer, "reactivated")
    if farmer.user_id:
        User.objects.filter(pk=farmer.user_id).update(is_active=True, deactivated_at=None)
    history.change_status(farmer, FarmerStatus.APPROVED, actor, remarks or "Access restored.", status_reason="")
    audit.record(AuditAction.FARMER_REACTIVATED, actor=actor, entity=farmer, changes={"remarks": remarks})
    return farmer
