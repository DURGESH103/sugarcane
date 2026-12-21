"""Status changes: one place that updates the farmer, keeps uniqueness keys in step and records history."""

from django.utils import timezone

from ..models import Farmer, FarmerBankAccount, FarmerStatus, FarmerStatusHistory


def _actor_label(actor) -> str:
    if actor is None or not getattr(actor, "pk", None):
        return "Farmer (self-registration)"
    return f"{actor.full_name} ({actor.role.name})" if hasattr(actor, "role") else str(actor)


def record(farmer: Farmer, from_status: str, to_status: str, actor, remarks: str = "") -> FarmerStatusHistory:
    return FarmerStatusHistory.objects.create(
        farmer=farmer,
        from_status=from_status,
        to_status=to_status,
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=_actor_label(actor),
        remarks=(remarks or "")[:500],
    )


def sync_unique_keys(farmer: Farmer) -> None:
    """Live records hold their mobile and bank fingerprint in the unique columns; rejected ones release them."""
    live = farmer.status != FarmerStatus.REJECTED
    farmer.active_mobile = farmer.mobile if live else None
    bank = FarmerBankAccount.objects.filter(farmer=farmer).first()
    if bank is not None:
        wanted = bank.account_fingerprint if live else None
        if bank.active_fingerprint != wanted:
            bank.active_fingerprint = wanted
            bank.save(update_fields=["active_fingerprint", "updated_at"])


def change_status(farmer: Farmer, to_status: str, actor, remarks: str = "", **fields) -> Farmer:
    """Move ``farmer`` to ``to_status``. Callers hold a row lock and have checked the transition."""
    from_status = farmer.status
    farmer.status = to_status
    for key, value in fields.items():
        setattr(farmer, key, value)
    if getattr(actor, "pk", None):
        farmer.updated_by = actor
    farmer.updated_at = timezone.now()
    sync_unique_keys(farmer)
    farmer.save()
    record(farmer, from_status, to_status, actor, remarks)
    return farmer
