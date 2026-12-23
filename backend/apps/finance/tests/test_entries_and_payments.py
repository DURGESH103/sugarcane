"""Advances, deductions, adjustments, payments, allocation, reversal, reconciliation, and access."""

import csv
import io
import threading
import uuid
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog
from apps.finance.models import EntryType, LedgerEntry, Payment, PaymentAllocation, PaymentStatus
from apps.finance.services import credits, entries, payments
from apps.finance.services.common import balance

pytestmark = pytest.mark.django_db
URL = "/api/v1/finance/"


@pytest.fixture
def credited(make_rate, make_accepted, accountant, season, verified_farmer):
    """Two accepted deliveries credited at ₹3400/t: 55,896.00 + 34,000.00 = 89,896.00."""
    make_rate("3400.00")
    first = make_accepted("16440")
    second = make_accepted("10000")
    credits.post_credits(accountant, season_id=season.pk)
    return verified_farmer, first, second


def _client(auth_client, role):
    client, user = auth_client(role)
    return client


# --------------------------------------------------------------------------- advances, deductions, adjustments
def test_advance_is_approved_by_another_person_and_recovered_from_credits(auth_client, verified_farmer, credited):
    farmer = verified_farmer
    clerk = _client(auth_client, "ACCOUNTANT")
    r = clerk.post(
        f"{URL}advances/",
        {"farmer": farmer.pk, "amount": "20000", "reason": "Fertiliser advance", "reference": "CHQ 4411"},
        format="json",
    )
    assert r.status_code == 201 and r.json()["data"]["status"] == "PENDING"
    aid = r.json()["data"]["id"]
    assert balance(farmer) == Decimal("89896.00")  # not in the ledger until approved
    assert clerk.post(f"{URL}advances/{aid}/approve/", {}, format="json").status_code == 403
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    assert boss.post(f"{URL}advances/{aid}/approve/", {}, format="json").json()["data"]["status"] == "APPROVED"
    assert balance(farmer) == Decimal("69896.00")
    data = boss.get(f"{URL}advances/", {"farmer": farmer.pk}).json()["data"][0]
    assert data["recovery"] == {"recovered": "20000.00", "remaining": "0.00", "state": "RECOVERED"}


def test_advance_recovery_is_oldest_first(verified_farmer, accountant, approver):
    farmer = verified_farmer
    import datetime as dt

    today = timezone.localdate()
    a1 = entries.create(
        accountant,
        "advance",
        {
            "farmer": farmer,
            "amount": Decimal("1000"),
            "reason": "Seed cane",
            "advance_date": today - dt.timedelta(days=9),
        },
    )
    a2 = entries.create(
        accountant,
        "advance",
        {
            "farmer": farmer,
            "amount": Decimal("1000"),
            "reason": "Fertiliser",
            "advance_date": today - dt.timedelta(days=2),
        },
    )
    entries.approve(approver, a1)
    entries.approve(approver, a2)
    LedgerEntry.objects.create(
        farmer=farmer,
        entry_type=EntryType.CANE_CREDIT,
        amount=Decimal("1500"),
        entry_date=today,
        description="test credit",
        posting_key="test:1",
    )
    recovery = entries.advance_recovery(farmer)
    assert recovery[a1.pk]["state"] == "RECOVERED"
    assert recovery[a2.pk] == {"recovered": Decimal("500.00"), "remaining": Decimal("500.00"), "state": "PARTIAL"}


def test_deductions_need_a_defined_category_and_a_reference(auth_client, verified_farmer, credited):
    farmer, first, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    base = {"farmer": farmer.pk, "amount": "1250.50", "reason": "Harvesting labour supplied by the factory"}
    assert clerk.post(f"{URL}deductions/", base, format="json").status_code == 400  # no category
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    assert (
        clerk.post(
            f"{URL}deduction-categories/", {"code": "LABOUR", "name": "Harvest labour"}, format="json"
        ).status_code
        == 403
    )
    cat = boss.post(f"{URL}deduction-categories/", {"code": "labour", "name": "Harvest labour"}, format="json").json()[
        "data"
    ]
    assert cat["code"] == "LABOUR"
    assert (
        clerk.post(f"{URL}deductions/", {**base, "category": cat["id"]}, format="json").status_code == 400
    )  # no reference
    r = clerk.post(
        f"{URL}deductions/",
        {**base, "category": cat["id"], "reference": "HL/2026/88", "delivery": first.pk},
        format="json",
    )
    assert r.status_code == 201
    did = r.json()["data"]["id"]
    boss.post(f"{URL}deductions/{did}/approve/", {}, format="json")
    assert balance(farmer) == Decimal("89896.00") - Decimal("1250.50")

    # Reversal adds an opposite line; the original stays.
    assert (
        boss.post(f"{URL}deductions/{did}/reverse/", {"reason": "Labour was the farmer's own"}, format="json").json()[
            "data"
        ]["status"]
        == "REVERSED"
    )
    assert balance(farmer) == Decimal("89896.00")
    types = list(LedgerEntry.objects.filter(deduction_id=did).values_list("entry_type", flat=True))
    assert types == [EntryType.DEDUCTION, EntryType.DEDUCTION_REVERSAL]
    assert boss.post(f"{URL}deductions/{did}/reverse/", {"reason": "Again please"}, format="json").status_code == 409


def test_adjustments_credit_or_debit(auth_client, verified_farmer, credited):
    farmer = verified_farmer
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    base = {"farmer": farmer.pk, "amount": "500", "reason": "Transport subsidy as per circular 7"}
    assert clerk.post(f"{URL}adjustments/", base, format="json").status_code == 400  # direction required
    aid = clerk.post(f"{URL}adjustments/", {**base, "direction": "CREDIT"}, format="json").json()["data"]["id"]
    boss.post(f"{URL}adjustments/{aid}/approve/", {}, format="json")
    assert balance(farmer) == Decimal("90396.00")
    bid = clerk.post(
        f"{URL}adjustments/", {**base, "direction": "DEBIT", "reason": "Excess paid last season"}, format="json"
    ).json()["data"]["id"]
    assert (
        clerk.post(f"{URL}adjustments/{bid}/cancel/", {"reason": "Entered twice"}, format="json").json()["data"][
            "status"
        ]
        == "CANCELLED"
    )
    assert boss.post(f"{URL}adjustments/{bid}/approve/", {}, format="json").status_code == 409
    assert balance(farmer) == Decimal("90396.00")


# --------------------------------------------------------------------------- payments
def _prepare(client, farmer, amount, **extra):
    return client.post(f"{URL}payments/", {"farmer": farmer.pk, "amount": str(amount), **extra}, format="json")


def test_partial_payments_allocate_oldest_delivery_first(auth_client, credited):
    farmer, first, second = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")

    r = _prepare(clerk, farmer, "60000")
    assert r.status_code == 201 and r.json()["data"]["status"] == "PREPARED"
    p1 = r.json()["data"]["id"]
    # The open payment reserves its amount: only 29,896.00 more can be prepared.
    r = _prepare(clerk, farmer, "30000")
    assert r.status_code == 409 and r.json()["error"]["code"] == "exceeds_outstanding"
    p2 = _prepare(clerk, farmer, "29896.00").json()["data"]["id"]

    assert clerk.post(f"{URL}payments/{p1}/approve/", {}, format="json").status_code == 403
    boss.post(f"{URL}payments/{p1}/approve/", {}, format="json")
    boss.post(f"{URL}payments/{p2}/approve/", {}, format="json")
    today = timezone.localdate().isoformat()
    r = clerk.post(f"{URL}payments/{p1}/paid/", {"bank_reference": "utr 0001 2345", "paid_on": today}, format="json")
    assert r.status_code == 200 and r.json()["data"]["bank_reference"] == "UTR00012345"
    allocs = {a["delivery_number"]: a["amount"] for a in r.json()["data"]["allocations"]}
    assert allocs == {first.delivery_number: "55896.00", second.delivery_number: "4104.00"}

    r = clerk.post(f"{URL}payments/{p2}/paid/", {"bank_reference": "UTR00012345", "paid_on": today}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_reference"
    r = clerk.post(f"{URL}payments/{p2}/paid/", {"bank_reference": "UTR00099999", "paid_on": today}, format="json")
    assert {a["delivery_number"]: a["amount"] for a in r.json()["data"]["allocations"]} == {
        second.delivery_number: "29896.00"
    }
    assert balance(farmer) == Decimal("0.00")
    assert _prepare(clerk, farmer, "1").status_code == 409  # nothing left to pay
    # No delivery was ever allocated more than it was credited.
    assert (
        PaymentAllocation.objects.filter(delivery=second, is_active=True).values_list("amount", flat=True).count() == 2
    )


def test_failed_and_cancelled_payments_never_touch_the_ledger(auth_client, credited):
    farmer, _, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    pid = _prepare(clerk, farmer, "10000").json()["data"]["id"]
    boss.post(f"{URL}payments/{pid}/approve/", {}, format="json")
    r = clerk.post(f"{URL}payments/{pid}/failed/", {"reason": "Account closed (bank return code R03)"}, format="json")
    assert r.json()["data"]["status"] == "FAILED"
    assert not LedgerEntry.objects.filter(payment_id=pid).exists()
    assert clerk.post(
        f"{URL}payments/{pid}/paid/", {"bank_reference": "UTR1", "paid_on": "2026-01-01"}, format="json"
    ).status_code in (400, 409)
    other = _prepare(clerk, farmer, "5000").json()["data"]["id"]
    clerk.post(f"{URL}payments/{other}/cancel/", {"reason": "Wrong amount entered"}, format="json")
    assert balance(farmer) == Decimal("89896.00")
    assert _prepare(clerk, farmer, "89896.00").status_code == 201  # failed/cancelled release the reserve


def test_reversal_restores_the_balance_and_releases_allocations(auth_client, credited):
    farmer, first, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    pid = _prepare(clerk, farmer, "50000").json()["data"]["id"]
    boss.post(f"{URL}payments/{pid}/approve/", {}, format="json")
    clerk.post(
        f"{URL}payments/{pid}/paid/",
        {"bank_reference": "UTR555", "paid_on": timezone.localdate().isoformat()},
        format="json",
    )
    assert balance(farmer) == Decimal("39896.00")
    # The person who recorded it paid cannot reverse it.
    assert clerk.post(f"{URL}payments/{pid}/reverse/", {"reason": "Returned by bank"}, format="json").status_code == 403
    r = boss.post(f"{URL}payments/{pid}/reverse/", {"reason": "Returned by the bank on 12 Dec"}, format="json")
    assert r.json()["data"]["status"] == "REVERSED"
    assert balance(farmer) == Decimal("89896.00")
    assert not PaymentAllocation.objects.filter(payment_id=pid, is_active=True).exists()
    types = list(LedgerEntry.objects.filter(payment_id=pid).order_by("id").values_list("entry_type", flat=True))
    assert types == [EntryType.PAYMENT, EntryType.PAYMENT_REVERSAL]


def test_resubmitting_a_payment_form_does_not_double_it(auth_client, credited):
    farmer, _, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    request_id = str(uuid.uuid4())
    a = _prepare(clerk, farmer, "1000", client_request_id=request_id)
    b = _prepare(clerk, farmer, "1000", client_request_id=request_id)
    assert (a.status_code, b.status_code) == (201, 200) and a.json()["data"]["id"] == b.json()["data"]["id"]
    assert Payment.objects.count() == 1


def test_bank_transfer_needs_verified_bank_details(auth_client, credited, admin):
    farmer, _, _ = credited
    farmer.bank_account.is_verified = False
    farmer.bank_account.save()
    clerk = _client(auth_client, "ACCOUNTANT")
    r = _prepare(clerk, farmer, "1000")
    assert r.status_code == 409 and r.json()["error"]["code"] == "bank_not_verified"
    assert _prepare(clerk, farmer, "1000", method="CHEQUE").status_code == 201


def test_bank_file_and_result_file(auth_client, credited):
    farmer, _, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    ids = []
    for amount in ("10000", "20000"):
        pid = _prepare(clerk, farmer, amount).json()["data"]["id"]
        boss.post(f"{URL}payments/{pid}/approve/", {}, format="json")
        ids.append(pid)
    r = clerk.post(f"{URL}payments/bank-file/", {"payments": ids}, format="json")
    assert r.status_code == 200
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][3] == "account_number" and len(rows) == 3
    assert rows[1][3] not in ("", None) and len(rows[1][3]) >= 9  # full number for the bank, only in this file
    assert AuditLog.objects.filter(action=AuditAction.BANK_FILE_EXPORTED).exists()
    assert boss.post(f"{URL}payments/bank-file/", {"payments": ids}, format="json").status_code == 403

    numbers = list(Payment.objects.filter(pk__in=ids).order_by("id").values_list("number", flat=True))
    body = "payment_number,status,amount,bank_reference,paid_on,reason\n"
    body += f"{numbers[0]},SUCCESS,10000.00,UTR777,{timezone.localdate()},\n"
    body += f"{numbers[1]},SUCCESS,19999.00,UTR778,{timezone.localdate()},\n"
    body += "PAY-1999-000001,SUCCESS,1.00,UTR1,,\n"
    upload = lambda: SimpleUploadedFile("result.csv", body.encode(), content_type="text/csv")  # noqa: E731
    preview = clerk.post(
        f"{URL}payments/result-file/", {"file": upload(), "commit": "false"}, format="multipart"
    ).json()["data"]
    assert preview["actions"] == 1 and preview["problems"] == 2
    assert Payment.objects.get(pk=ids[0]).status == PaymentStatus.APPROVED  # preview changes nothing
    clerk.post(f"{URL}payments/result-file/", {"file": upload(), "commit": "true"}, format="multipart")
    first = Payment.objects.get(pk=ids[0])
    assert first.status == PaymentStatus.PAID and first.reconciliation_status == "MATCHED"
    assert Payment.objects.get(pk=ids[1]).status == PaymentStatus.APPROVED  # amount mismatch is never forced


def test_manual_reconciliation_flags_mismatches(auth_client, credited):
    farmer, _, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    pid = _prepare(clerk, farmer, "1000").json()["data"]["id"]
    boss.post(f"{URL}payments/{pid}/approve/", {}, format="json")
    clerk.post(
        f"{URL}payments/{pid}/paid/",
        {"bank_reference": "UTR42", "paid_on": timezone.localdate().isoformat()},
        format="json",
    )
    r = boss.post(
        f"{URL}payments/{pid}/reconcile/", {"statement_amount": "999.00", "statement_reference": "UTR42"}, format="json"
    )
    assert r.json()["data"]["reconciliation_status"] == "MISMATCH"
    r = boss.post(
        f"{URL}payments/{pid}/reconcile/",
        {"statement_amount": "1000.00", "statement_reference": "utr42"},
        format="json",
    )
    assert r.json()["data"]["reconciliation_status"] == "MATCHED"
    receipt = clerk.post(f"{URL}payments/{pid}/receipt/").json()["data"]
    assert receipt["copy_number"] == 1 and receipt["payment"]["number"]


def test_statement_follows_the_agreed_formula(auth_client, credited, accountant, approver):
    farmer, _, _ = credited
    adv = entries.create(
        accountant, "advance", {"farmer": farmer, "amount": Decimal("5000"), "reason": "Seed cane advance"}
    )
    entries.approve(approver, adv)
    adj = entries.create(
        accountant,
        "adjustment",
        {"farmer": farmer, "amount": Decimal("250"), "reason": "Bonus as per circular", "direction": "CREDIT"},
    )
    entries.approve(approver, adj)
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    data = boss.get(f"{URL}farmers/{farmer.pk}/statement/").json()["data"]
    assert data["cane_amount"] == "89896.00" and data["advances"] == "5000.00" and data["adjustments"] == "250.00"
    assert data["balance"] == "85146.00"  # 89896 + 250 − 5000
    ledger = boss.get(f"{URL}ledger/", {"farmer": farmer.pk}).json()
    assert ledger["data"][0]["running_balance"] == "85146.00"
    outstanding = boss.get(f"{URL}outstanding/").json()
    assert outstanding["data"][0]["balance"] == "85146.00" and outstanding["meta"]["total_amount"] == "85146.00"
    assert boss.get(f"{URL}summary/").json()["data"]["payable"]["amount"] == "85146.00"


def test_farmers_see_only_their_own_account(credited, make_farmer):
    from apps.farmers.tests.test_access import farmer_client

    farmer, _, _ = credited
    other = make_farmer(approve_now=True)
    client = farmer_client(farmer)
    mine = client.get("/api/v1/farmer/me/finance/").json()["data"]
    assert (
        mine["balance"] == "89896.00"
        and mine["accepted_kg"] == "26440.000"
        and mine["rates"][0]["rate_per_tonne"] == "3400.00"
    )
    assert client.get("/api/v1/farmer/me/ledger/").json()["meta"]["pagination"]["total"] == 2
    assert client.get(f"{URL}ledger/", {"farmer": farmer.pk}).status_code == 403
    assert farmer_client(other).get("/api/v1/farmer/me/finance/").json()["data"]["balance"] == "0.00"


@pytest.mark.parametrize(
    ("role", "allowed"),
    [
        ("SUPER_ADMIN", {"view", "prepare", "approve", "record", "rates", "categories"}),
        ("FACTORY_MANAGER", {"view"}),
        ("ACCOUNTS_MANAGER", {"view", "approve", "rates", "categories"}),
        ("ACCOUNTANT", {"view", "prepare", "record"}),
        ("REGISTRATION_OFFICER", set()),
        ("WEIGHBRIDGE_OPERATOR", set()),
    ],
)
def test_finance_permissions(auth_client, credited, role, allowed):
    farmer, _, _ = credited
    client = _client(auth_client, role)
    checks = {
        "view": lambda: client.get(f"{URL}summary/"),
        "prepare": lambda: client.post(f"{URL}payments/", {}, format="json"),
        "approve": lambda: client.post(f"{URL}payments/999999/approve/", {}, format="json"),
        "record": lambda: client.post(f"{URL}payments/bank-file/", {}, format="json"),
        "rates": lambda: client.post(f"{URL}rates/", {}, format="json"),
        "categories": lambda: client.post(f"{URL}deduction-categories/", {}, format="json"),
    }
    for name, call in checks.items():
        status = call().status_code
        assert (status == 403) is (name not in allowed), (role, name, status)


def test_money_actions_are_audited(auth_client, credited):
    farmer, _, _ = credited
    clerk = _client(auth_client, "ACCOUNTANT")
    boss = _client(auth_client, "ACCOUNTS_MANAGER")
    pid = _prepare(clerk, farmer, "100").json()["data"]["id"]
    boss.post(f"{URL}payments/{pid}/approve/", {}, format="json")
    clerk.post(
        f"{URL}payments/{pid}/paid/",
        {"bank_reference": "UTR9001", "paid_on": timezone.localdate().isoformat()},
        format="json",
    )
    actions = set(
        AuditLog.objects.filter(entity_id=str(pid), entity_type="finance.Payment").values_list("action", flat=True)
    )
    assert {AuditAction.PAYMENT_PREPARED, AuditAction.PAYMENT_APPROVED, AuditAction.PAYMENT_PAID} <= actions
    assert AuditLog.objects.filter(action=AuditAction.CANE_CREDITS_POSTED).exists()
    events = [e["event"] for e in clerk.get(f"{URL}payments/{pid}/").json()["data"]["events"]]
    assert events == ["PREPARED", "APPROVED", "PAID"]


# --------------------------------------------------------------------------- concurrency
@pytest.mark.django_db(transaction=True)
@pytest.mark.skipif(connection.vendor == "sqlite", reason="Row locks need MySQL; SQLite serialises writers differently")
def test_two_people_preparing_at_once_cannot_overpay(credited, make_user):
    farmer, _, _ = credited
    clerks = [make_user("ACCOUNTANT"), make_user("ACCOUNTANT")]
    results = []
    barrier = threading.Barrier(2)

    def attempt(user):
        from django.db import connections

        barrier.wait()
        try:
            payments.prepare(user, farmer, {"amount": Decimal("60000")})
            results.append("ok")
        except Exception as exc:  # noqa: BLE001
            results.append(getattr(exc, "error_code", type(exc).__name__))
        finally:
            connections.close_all()

    threads = [threading.Thread(target=attempt, args=(u,)) for u in clerks]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == ["exceeds_outstanding", "ok"]
    assert Payment.objects.filter(farmer=farmer).count() == 1
