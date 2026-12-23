"""Cane rates: drafted, sent for approval, approved by another person, then frozen.

A change to an approved rate is a new rate with a later effective date; the old one stays in the
history. The rate that applies to a delivery is the approved rate for its season and variety with
the latest effective date on or before the pricing date; a variety's own rate beats an
"all varieties" rate.
"""

from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction

from ..models import CaneRate, LedgerEntry, RateStatus
from .common import conflict, ensure_other_person, error, money, require_reason

EDITABLE = ("season", "variety", "rate_per_tonne", "effective_from", "policy_reference", "remarks")


def _key(rate: CaneRate) -> str:
    return f"{rate.season_id}:{rate.variety_id or 0}:{rate.effective_from.isoformat()}"


def _lock(rate: CaneRate) -> CaneRate:
    return CaneRate.objects.select_for_update().select_related("season", "variety").get(pk=rate.pk)


@transaction.atomic
def save_draft(actor, data: dict, instance: CaneRate | None = None) -> CaneRate:
    if instance is not None:
        instance = _lock(instance)
        if instance.status not in (RateStatus.DRAFT, RateStatus.REJECTED):
            raise conflict(
                "Only a draft or rejected rate can be changed. Approved rates are fixed; add a new rate instead."
            )
    rate = instance or CaneRate(created_by=actor, status=RateStatus.DRAFT)
    for key in EDITABLE:
        if key in data:
            value = data[key]
            setattr(rate, key, value.strip() if isinstance(value, str) else value)
    rate.rate_per_tonne = money(rate.rate_per_tonne)
    if rate.rate_per_tonne <= 0:
        raise error("The rate must be more than zero.", "rate_per_tonne")
    if not (rate.policy_reference or "").strip():
        raise error("Give the notification or decision this rate comes from.", "policy_reference")
    if rate.variety is not None and not rate.variety.is_active and instance is None:
        raise error(f"The variety {rate.variety.code} is no longer in use.", "variety")
    if instance is not None and instance.status == RateStatus.REJECTED:
        rate.status = RateStatus.DRAFT  # editing a rejected rate makes it a draft again
    rate.updated_by = actor
    rate.save()
    audit.record(
        AuditAction.RATE_UPDATED if instance else AuditAction.RATE_CREATED,
        actor=actor,
        entity=rate,
        changes={
            "rate_per_tonne": str(rate.rate_per_tonne),
            "effective_from": str(rate.effective_from),
            "variety": rate.variety_id,
            "season": rate.season_id,
        },
    )
    return rate


@transaction.atomic
def submit(actor, rate: CaneRate) -> CaneRate:
    rate = _lock(rate)
    if rate.status != RateStatus.DRAFT:
        raise conflict("Only a draft rate can be sent for approval.")
    rate.status = RateStatus.PENDING
    rate.submitted_by = actor
    rate.submitted_at = timezone.now()
    rate.updated_by = actor
    rate.save()
    audit.record(
        AuditAction.RATE_SUBMITTED, actor=actor, entity=rate, changes={"rate_per_tonne": str(rate.rate_per_tonne)}
    )
    return rate


@transaction.atomic
def approve(actor, rate: CaneRate, remarks: str = "") -> CaneRate:
    rate = _lock(rate)
    if rate.status != RateStatus.PENDING:
        raise conflict("Only a rate waiting for approval can be approved.")
    for prepared_by in {rate.created_by_id, rate.submitted_by_id}:
        ensure_other_person(actor, prepared_by, "rate")
    rate.status = RateStatus.APPROVED
    rate.approved_key = _key(rate)
    rate.decided_by = actor
    rate.decided_at = timezone.now()
    rate.decision_remarks = (remarks or "").strip()[:500]
    rate.updated_by = actor
    try:
        with transaction.atomic():
            rate.save()
    except IntegrityError as exc:
        raise conflict(
            "An approved rate already exists for this variety and effective date. Withdraw it or choose another date.",
            "duplicate_rate",
            "effective_from",
        ) from exc
    audit.record(
        AuditAction.RATE_APPROVED,
        actor=actor,
        entity=rate,
        changes={
            "rate_per_tonne": str(rate.rate_per_tonne),
            "effective_from": str(rate.effective_from),
            "remarks": rate.decision_remarks,
        },
    )
    return rate


@transaction.atomic
def reject(actor, rate: CaneRate, reason: str) -> CaneRate:
    rate = _lock(rate)
    if rate.status != RateStatus.PENDING:
        raise conflict("Only a rate waiting for approval can be rejected.")
    reason = require_reason(reason, "rejecting the rate")
    rate.status = RateStatus.REJECTED
    rate.decided_by = actor
    rate.decided_at = timezone.now()
    rate.decision_remarks = reason
    rate.updated_by = actor
    rate.save()
    audit.record(AuditAction.RATE_REJECTED, actor=actor, entity=rate, changes={"reason": reason})
    return rate


@transaction.atomic
def withdraw(actor, rate: CaneRate, reason: str) -> CaneRate:
    """Take back an approved rate that was never used for a payment calculation (a mistake)."""
    rate = _lock(rate)
    if rate.status != RateStatus.APPROVED:
        raise conflict("Only an approved rate can be withdrawn.")
    if LedgerEntry.objects.filter(rate=rate).exists():
        raise conflict(
            "Cane credits have been posted with this rate, so it cannot be withdrawn. Approve a new rate instead.",
            "rate_in_use",
        )
    reason = require_reason(reason, "withdrawing the rate")
    rate.status = RateStatus.WITHDRAWN
    rate.approved_key = None
    rate.decision_remarks = reason
    rate.updated_by = actor
    rate.save()
    audit.record(AuditAction.RATE_WITHDRAWN, actor=actor, entity=rate, changes={"reason": reason})
    return rate


def applicable_rate(season_id: int, variety_id: int, on: date) -> CaneRate | None:
    candidates = CaneRate.objects.filter(
        Q(variety_id=variety_id) | Q(variety__isnull=True),
        season_id=season_id,
        status=RateStatus.APPROVED,
        effective_from__lte=on,
    )
    own = candidates.filter(variety_id=variety_id).order_by("-effective_from", "-id").first()
    return own or candidates.filter(variety__isnull=True).order_by("-effective_from", "-id").first()
