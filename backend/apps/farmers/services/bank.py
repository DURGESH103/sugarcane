"""Bank account details: stored encrypted, shown masked, revealed only with permission (and logged)."""

from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core import crypto

from ..models import Farmer, FarmerBankAccount, FarmerStatus
from . import duplicates


def set_bank_account(farmer: Farmer, data: dict, actor, *, verified: bool = False) -> FarmerBankAccount:
    """Create or replace the farmer's bank account. Any change needs verifying again."""
    number = data["account_number"]
    ifsc = data["ifsc"]
    fingerprint = duplicates.bank_fingerprint(number, ifsc)
    live = farmer.status != FarmerStatus.REJECTED
    if live:
        duplicates.ensure_bank_account_available(fingerprint, exclude_farmer=farmer)
    bank = FarmerBankAccount.objects.filter(farmer=farmer).first()
    created = bank is None
    previous = None if created else {"ifsc": bank.ifsc, "last4": bank.account_last4, "bank": bank.bank_name}
    bank = bank or FarmerBankAccount(farmer=farmer)
    bank.account_holder_name = data["account_holder_name"]
    bank.account_number_encrypted = crypto.encrypt(number)
    bank.account_last4 = number[-4:]
    bank.account_fingerprint = fingerprint
    bank.active_fingerprint = fingerprint if live else None
    bank.ifsc = ifsc
    bank.bank_name = data["bank_name"]
    bank.branch_name = data.get("branch_name", "")
    bank.is_verified = verified
    bank.verified_by = actor if verified else None
    bank.verified_at = timezone.now() if verified else None
    bank.updated_by = actor if getattr(actor, "pk", None) else None
    bank.save()
    if not created:
        audit.record(
            AuditAction.FARMER_BANK_UPDATED,
            actor=actor,
            entity=farmer,
            changes={
                "from": previous,
                "to": {"ifsc": bank.ifsc, "last4": bank.account_last4, "bank": bank.bank_name},
                "verified": verified,
            },
        )
    return bank


def verify_bank_account(farmer: Farmer, actor) -> FarmerBankAccount:
    bank = farmer.bank_account
    bank.is_verified = True
    bank.verified_by = actor
    bank.verified_at = timezone.now()
    bank.save(update_fields=["is_verified", "verified_by", "verified_at", "updated_at"])
    audit.record(AuditAction.FARMER_BANK_VERIFIED, actor=actor, entity=farmer, changes={"last4": bank.account_last4})
    return bank


def reveal_account_number(farmer: Farmer, actor) -> str:
    bank = farmer.bank_account
    number = crypto.decrypt(bank.account_number_encrypted)
    audit.record(AuditAction.FARMER_BANK_REVEALED, actor=actor, entity=farmer, changes={"last4": bank.account_last4})
    return number
