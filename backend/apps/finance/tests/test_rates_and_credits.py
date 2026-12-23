"""Cane rates (approval, history, applicability) and payment calculation (amounts, posting, revisions)."""

import datetime as dt
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog
from apps.finance.models import CaneRate, EntryType, LedgerEntry, RateStatus
from apps.finance.services import credits
from apps.finance.services import rates as rate_service
from apps.finance.services.common import cane_amount
from apps.weighbridge.models import Weighment
from apps.weighbridge.services import weighments as wb

pytestmark = pytest.mark.django_db
RATES = "/api/v1/finance/rates/"
CALC = "/api/v1/finance/calculation/"
TODAY = timezone.localdate


# --------------------------------------------------------------------------- amounts
@pytest.mark.parametrize(
    ("kg", "rate", "expected"),
    [
        ("16440", "3400.00", "55896.00"),  # 16.44 t × 3400
        ("16440", "3400.55", "55905.04"),  # 55905.042 → paisa
        ("1", "5.00", "0.01"),  # 0.005 rounds half up (not to even)
        ("1", "4.99", "0.00"),  # 0.00499
        ("12345.678", "3150.75", "38898.14"),  # 12.345678 × 3150.75 = 38898.1449…
    ],
)
def test_cane_amount_is_exact_decimal_rounded_once(kg, rate, expected):
    assert cane_amount(Decimal(kg), Decimal(rate)) == Decimal(expected)


# --------------------------------------------------------------------------- rates
def _rate_payload(season, **extra):
    return {
        "season": season.pk,
        "rate_per_tonne": "3400.00",
        "effective_from": (TODAY() - dt.timedelta(days=10)).isoformat(),
        "policy_reference": "Board resolution 12/2026",
        **extra,
    }


def test_rate_needs_a_second_person_and_is_frozen_once_approved(auth_client, season):
    preparer, _ = auth_client("ACCOUNTS_MANAGER")
    r = preparer.post(RATES, _rate_payload(season), format="json")
    assert r.status_code == 201 and r.json()["data"]["status"] == "DRAFT"
    rid = r.json()["data"]["id"]
    assert preparer.post(f"{RATES}{rid}/submit/").json()["data"]["status"] == "PENDING"
    # The accounts manager may not approve rates; a super admin who did not prepare it may.
    assert preparer.post(f"{RATES}{rid}/approve/", {}, format="json").status_code == 403
    approver, _ = auth_client("FACTORY_MANAGER")
    r = approver.post(f"{RATES}{rid}/approve/", {"remarks": "As per FRP"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "APPROVED"
    assert preparer.patch(f"{RATES}{rid}/", {"rate_per_tonne": "9999.00"}, format="json").status_code == 409
    assert CaneRate.objects.get(pk=rid).rate_per_tonne == Decimal("3400.00")
    assert AuditLog.objects.filter(action=AuditAction.RATE_APPROVED, entity_id=str(rid)).exists()


def test_preparer_cannot_approve_even_with_approval_rights(auth_client, season):
    admin_client, _ = auth_client("SUPER_ADMIN")
    rid = admin_client.post(RATES, _rate_payload(season), format="json").json()["data"]["id"]
    admin_client.post(f"{RATES}{rid}/submit/")
    r = admin_client.post(f"{RATES}{rid}/approve/", {}, format="json")
    assert r.status_code == 403 and r.json()["error"]["code"] == "same_person"


def test_rejected_rate_can_be_corrected_and_resubmitted(auth_client, season):
    preparer, _ = auth_client("ACCOUNTS_MANAGER")
    approver, _ = auth_client("FACTORY_MANAGER")
    rid = preparer.post(RATES, _rate_payload(season), format="json").json()["data"]["id"]
    preparer.post(f"{RATES}{rid}/submit/")
    assert approver.post(f"{RATES}{rid}/reject/", {"reason": "no"}, format="json").status_code == 400
    approver.post(f"{RATES}{rid}/reject/", {"reason": "Rate is per quintal in the circular"}, format="json")
    r = preparer.patch(f"{RATES}{rid}/", {"rate_per_tonne": "3500.00"}, format="json")
    assert r.json()["data"]["status"] == "DRAFT" and r.json()["data"]["rate_per_tonne"] == "3500.00"


def test_one_approved_rate_per_variety_and_date(make_rate, approver, manager, season):
    make_rate("3400.00", effective_from=TODAY())
    second = rate_service.save_draft(
        approver,
        {
            "season": season,
            "variety": None,
            "rate_per_tonne": Decimal("3500"),
            "effective_from": TODAY(),
            "policy_reference": "Duplicate",
        },
    )
    rate_service.submit(approver, second)
    with pytest.raises(Exception) as excinfo:
        rate_service.approve(manager, second)
    assert "already exists" in str(excinfo.value.detail)


def test_variety_rate_beats_the_general_rate_and_dates_decide(make_rate, season, variety):
    general = make_rate("3400.00", effective_from=TODAY() - dt.timedelta(days=60))
    own_old = make_rate("3500.00", variety=variety, effective_from=TODAY() - dt.timedelta(days=60))
    own_new = make_rate("3600.00", variety=variety, effective_from=TODAY() - dt.timedelta(days=5))
    assert rate_service.applicable_rate(season.pk, variety.pk, TODAY()) == own_new
    assert rate_service.applicable_rate(season.pk, variety.pk, TODAY() - dt.timedelta(days=10)) == own_old
    assert rate_service.applicable_rate(season.pk, variety.pk + 999, TODAY()) == general
    assert rate_service.applicable_rate(season.pk, variety.pk, TODAY() - dt.timedelta(days=90)) is None


def test_withdraw_only_unused_rates(make_rate, make_accepted, accountant, manager):
    unused = make_rate("3100.00", effective_from=TODAY() - dt.timedelta(days=400))
    rate_service.withdraw(manager, unused, "Entered with the wrong year")
    assert CaneRate.objects.get(pk=unused.pk).status == RateStatus.WITHDRAWN
    used = make_rate("3400.00")
    make_accepted()
    credits.post_credits(accountant, season_id=used.season_id)
    with pytest.raises(Exception) as excinfo:
        rate_service.withdraw(manager, used, "Changed our mind")
    assert excinfo.value.error_code == "rate_in_use"


# --------------------------------------------------------------------------- calculation and posting
def test_calculation_lists_missing_rates_then_posts_once(auth_client, make_accepted, make_rate, season):
    delivery = make_accepted("16440")
    client, _ = auth_client("ACCOUNTANT")
    data = client.get(CALC, {"season": season.pk}).json()["data"]
    assert data["counts"]["RATE_MISSING"] == 1 and data["rows"][0]["amount"] is None

    make_rate("3400.00")
    data = client.get(CALC, {"season": season.pk}).json()["data"]
    assert data["counts"]["READY"] == 1 and data["to_post"] == "55896.00"
    row = data["rows"][0]
    assert row["quantity_kg"] == "16440.000" and row["rate_per_tonne"] == "3400.00" and row["amount"] == "55896.00"

    r = client.post(CALC, {"season": season.pk}, format="json")
    assert r.json()["data"] == {"posted": 1, "revised": 0, "amount": "55896.00"}
    assert client.post(CALC, {"season": season.pk}, format="json").json()["data"]["posted"] == 0  # nothing twice
    entry = LedgerEntry.objects.get(delivery=delivery)
    assert entry.entry_type == EntryType.CANE_CREDIT and entry.amount == Decimal("55896.00")
    assert entry.quantity_kg == Decimal("16440") and entry.rate_per_tonne == Decimal("3400.00")
    assert client.get(CALC, {"season": season.pk}).json()["data"]["counts"]["POSTED"] == 1


def test_weight_correction_after_posting_adds_a_revision_line(
    make_accepted, make_rate, accountant, admin, manager, season
):
    make_rate("3400.00")
    delivery = make_accepted("16440")
    credits.post_credits(accountant, season_id=season.pk)
    weighment = Weighment.objects.get(delivery=delivery)
    correction = wb.request_correction(
        admin, weighment, "TARE", weighment.effective_tare_kg - 100, "Tarpaulin weighed with the tare"
    )
    wb.approve_correction(manager, correction)  # net now 16540 kg

    rows = credits.calculate(season_id=season.pk)
    assert rows[0]["state"] == "REVISION" and rows[0]["difference"] == Decimal("340.00")
    assert credits.post_credits(accountant, season_id=season.pk)["revised"] == 1
    lines = LedgerEntry.objects.filter(delivery=delivery).order_by("id")
    assert [line.entry_type for line in lines] == [EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION]
    assert sum(line.amount for line in lines) == Decimal("56236.00")  # 16.54 t × 3400
    assert lines[0].amount == Decimal("55896.00")  # the original line is unchanged


def test_a_rate_approved_later_with_an_earlier_date_revises_credits(make_accepted, make_rate, accountant, season):
    make_rate("3400.00", effective_from=TODAY() - dt.timedelta(days=60))
    make_accepted("10000")
    credits.post_credits(accountant, season_id=season.pk)
    make_rate("3450.00", effective_from=TODAY() - dt.timedelta(days=1))  # rate revised from yesterday
    rows = credits.calculate(season_id=season.pk)
    assert rows[0]["state"] == "REVISION" and rows[0]["difference"] == Decimal("500.00")


def test_only_preparers_post_credits(auth_client, make_accepted, make_rate, season):
    make_rate()
    make_accepted()
    for role, allowed in [
        ("ACCOUNTS_MANAGER", False),
        ("FACTORY_MANAGER", False),
        ("ACCOUNTANT", True),
        ("WEIGHBRIDGE_OPERATOR", False),
    ]:
        client, _ = auth_client(role)
        status = client.post(CALC, {"season": season.pk}, format="json").status_code
        assert (status == 403) is (not allowed), role
