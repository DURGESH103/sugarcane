"""Duplicate detection.

Hard rules block a record outright: a mobile number or bank account already used by a live
(non-rejected) farmer, or a mobile number that belongs to any user account.
Soft rules only warn: an officer must review the matches before the registration can be verified.
"""

from django.db.models import Q

from apps.accounts.constants import RoleCode
from apps.accounts.models import User
from apps.core import crypto
from apps.core.exceptions import ServiceError

from ..models import Farmer, FarmerBankAccount, FarmerStatus
from ..validators import name_key

BANK_NAMESPACE = "bank-account"


def bank_fingerprint(account_number: str, ifsc: str) -> str:
    # The account number alone identifies the account at its bank; IFSC narrows it to that bank.
    return crypto.fingerprint(f"{ifsc[:4]}:{account_number}", namespace=BANK_NAMESPACE)


def _conflict(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="duplicate", status_code=409, fields={field: [message]})


def ensure_mobile_available(mobile: str, *, exclude_farmer: Farmer | None = None) -> None:
    live = Farmer.objects.filter(active_mobile=mobile)
    if exclude_farmer is not None:
        live = live.exclude(pk=exclude_farmer.pk)
    existing = live.first()
    if existing is not None:
        label = existing.farmer_code or existing.application_ref
        raise _conflict("mobile", f"This mobile number is already registered ({label}).")
    users = User.objects.filter(mobile=mobile).exclude(unlinked_farmer_accounts())
    if exclude_farmer is not None and exclude_farmer.user_id:
        users = users.exclude(pk=exclude_farmer.user_id)
    if users.exists():
        raise _conflict("mobile", "This mobile number already belongs to another account.")


def unlinked_farmer_accounts() -> Q:
    """Farmer-role accounts without a farmer record (e.g. created on the Users page before Phase 2).

    They do not block a registration with the same mobile number: approval links the account instead.
    """
    return Q(role__code=RoleCode.FARMER, farmer_profile__isnull=True)


def ensure_bank_account_available(fingerprint: str, *, exclude_farmer: Farmer | None = None) -> None:
    qs = FarmerBankAccount.objects.filter(active_fingerprint=fingerprint).select_related("farmer")
    if exclude_farmer is not None:
        qs = qs.exclude(farmer=exclude_farmer)
    existing = qs.first()
    if existing is not None:
        label = existing.farmer.farmer_code or existing.farmer.application_ref
        raise _conflict("account_number", f"This bank account is already registered to another farmer ({label}).")


def find_possible_duplicates(farmer: Farmer) -> list[int]:
    """Ids of live farmers that may be the same person."""
    if not farmer.name_key:
        return []
    rules = Q(village_id=farmer.village_id)
    if farmer.date_of_birth:
        rules |= Q(date_of_birth=farmer.date_of_birth)
    relative_key = name_key(farmer.relative_name)
    candidates = (
        Farmer.objects.filter(name_key=farmer.name_key)
        .exclude(status=FarmerStatus.REJECTED)
        .exclude(pk=farmer.pk)
        .only("id", "village_id", "date_of_birth", "relative_name")
    )
    matches = [c.pk for c in candidates.filter(rules)]
    matches += [c.pk for c in candidates if c.pk not in matches and name_key(c.relative_name) == relative_key]
    return sorted(set(matches))


def refresh_possible_duplicates(farmer: Farmer) -> list[int]:
    """Recompute soft matches. Reviews stay valid only for the matches they covered."""
    farmer.possible_duplicate_ids = find_possible_duplicates(farmer)
    return farmer.possible_duplicate_ids
