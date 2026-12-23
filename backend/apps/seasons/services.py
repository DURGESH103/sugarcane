"""Adding, editing, opening and closing seasons."""

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from .models import Season, SeasonStatus

EDITABLE_FIELDS = ("name", "code", "start_date", "end_date", "remarks")


def _conflict(message: str, field: str | None = None, code: str = "conflict") -> ServiceError:
    return ServiceError(message, code=code, status_code=409, fields={field: [message]} if field else None)


def _check_unique_and_dates(data: dict, instance: Season | None) -> None:
    exclude = getattr(instance, "pk", None)
    others = Season.objects.exclude(pk=exclude) if exclude else Season.objects.all()
    name = data["name"]
    code = data["code"]
    if others.filter(name__iexact=name).exists():
        raise _conflict(f"A season named {name} already exists.", "name", "duplicate")
    if others.filter(code=code).exists():
        raise _conflict(f"The code {code} is already used by another season.", "code", "duplicate")
    if data["end_date"] < data["start_date"]:
        message = "The end date must be on or after the start date."
        raise ServiceError(message, code="validation_error", fields={"end_date": [message]})
    overlap = others.filter(start_date__lte=data["end_date"], end_date__gte=data["start_date"]).first()
    if overlap is not None:
        message = f"These dates overlap season {overlap.name} ({overlap.start_date} to {overlap.end_date})."
        raise _conflict(message, "start_date", "overlap")


@transaction.atomic
def save_season(actor, data: dict, instance: Season | None = None) -> Season:
    if instance is not None:
        instance = Season.objects.select_for_update().get(pk=instance.pk)
        if instance.is_closed:
            raise _conflict("A closed season cannot be changed. Reopen it first.", code="invalid_status")
    merged = {key: data.get(key, getattr(instance, key, None)) for key in EDITABLE_FIELDS}
    merged["name"] = (merged["name"] or "").strip()
    merged["code"] = (merged["code"] or "").strip().upper()
    merged["remarks"] = (merged["remarks"] or "").strip()
    _check_unique_and_dates(merged, instance)
    season = instance or Season(created_by=actor, status=SeasonStatus.PLANNED)
    changes = {}
    for key, value in merged.items():
        old = getattr(season, key, None)
        if instance is None or old != value:
            changes[key] = str(value)
        setattr(season, key, value)
    season.updated_by = actor
    try:
        with transaction.atomic():
            season.save()
    except IntegrityError as exc:
        raise _conflict("Another season already uses this name or code.", "name", "duplicate") from exc
    if changes:
        audit.record(
            AuditAction.SEASON_UPDATED if instance else AuditAction.SEASON_CREATED,
            actor=actor,
            entity=season,
            changes=changes,
        )
    return season


def _lock(season: Season) -> Season:
    return Season.objects.select_for_update().get(pk=season.pk)


def _change_status(actor, season: Season, to_status: str, remarks: str) -> Season:
    from_status = season.status
    season.status = to_status
    season.active_flag = True if to_status == SeasonStatus.ACTIVE else None
    now = timezone.now()
    if to_status == SeasonStatus.ACTIVE:
        season.opened_at = now
        season.closed_at = None
    elif to_status == SeasonStatus.CLOSED:
        season.closed_at = now
    season.updated_by = actor
    try:
        with transaction.atomic():
            season.save()
    except IntegrityError as exc:
        raise _conflict("Another season is already active. Close it first.", code="season_active") from exc
    audit.record(
        AuditAction.SEASON_STATUS_CHANGED,
        actor=actor,
        entity=season,
        changes={"from": from_status, "to": to_status, "remarks": remarks},
    )
    return season


def _ensure_no_other_active(season: Season) -> None:
    active = Season.objects.filter(status=SeasonStatus.ACTIVE).exclude(pk=season.pk).first()
    if active is not None:
        raise _conflict(f"Season {active.name} is still active. Close it before opening another.", code="season_active")


@transaction.atomic
def open_season(actor, season: Season, remarks: str = "") -> Season:
    season = _lock(season)
    if season.status != SeasonStatus.PLANNED:
        raise _conflict("Only a planned season can be opened.", code="invalid_status")
    _ensure_no_other_active(season)
    return _change_status(actor, season, SeasonStatus.ACTIVE, remarks)


@transaction.atomic
def close_season(actor, season: Season, remarks: str = "") -> Season:
    season = _lock(season)
    if season.status != SeasonStatus.ACTIVE:
        raise _conflict("Only the active season can be closed.", code="invalid_status")
    from apps.procurement.models import OPEN_DELIVERY_STATUSES, CaneDelivery

    open_count = CaneDelivery.objects.filter(season=season, status__in=OPEN_DELIVERY_STATUSES).count()
    if open_count:
        raise _conflict(
            f"{open_count} deliveries in this season are still open. Finish or cancel them before closing the season.",
            code="open_deliveries",
        )
    return _change_status(actor, season, SeasonStatus.CLOSED, remarks)


@transaction.atomic
def reopen_season(actor, season: Season, reason: str) -> Season:
    season = _lock(season)
    if season.status != SeasonStatus.CLOSED:
        raise _conflict("Only a closed season can be reopened.", code="invalid_status")
    reason = (reason or "").strip()
    if len(reason) < 5:
        message = "Give a reason for reopening the season."
        raise ServiceError(message, code="validation_error", fields={"reason": [message]})
    _ensure_no_other_active(season)
    return _change_status(actor, season, SeasonStatus.ACTIVE, reason)


def active_season() -> Season | None:
    return Season.objects.filter(status=SeasonStatus.ACTIVE).first()
