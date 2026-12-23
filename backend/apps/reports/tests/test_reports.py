"""Reports: totals agree with the records, date boundaries, permissions and exports."""

import csv
import datetime as dt
import io
from decimal import Decimal

import pytest
from django.utils import timezone
from openpyxl import load_workbook

from apps.audit.models import AuditAction, AuditLog
from apps.finance.services import credits, entries, payments
from apps.procurement.models import CaneDelivery
from apps.reports.models import FactoryProfile
from apps.reports.services.definitions import REPORTS
from apps.weighbridge.models import Weighment

pytestmark = pytest.mark.django_db
BASE = "/api/v1/reports/"


def today():
    return timezone.localdate()


def received_on(delivery, day):
    """Move a delivery's weighment confirmation to another day (as if weighed then)."""
    Weighment.objects.filter(delivery=delivery, status="COMPLETED").update(confirmed_on=day)


@pytest.fixture
def supply(make_farmer, make_accepted, farmer, other_village):
    """Three accepted deliveries from two farmers in two villages, received on different days."""
    sita = make_farmer(approve_now=True, full_name="Sita Devi", village=other_village)
    d1 = make_accepted("10000", for_farmer=farmer)  # 100 qtl
    d2 = make_accepted("5550", for_farmer=farmer)  # 55.50 qtl
    d3 = make_accepted("8000", for_farmer=sita)  # 80 qtl
    received_on(d1, today() - dt.timedelta(days=2))
    received_on(d2, today() - dt.timedelta(days=1))
    return {"ganesh": farmer, "sita": sita, "deliveries": (d1, d2, d3)}


def run(client, key, **params):
    r = client.get(f"{BASE}{key}/", params)
    assert r.status_code == 200, r.content
    return r.json()


def test_catalogue_lists_the_thirteen_reports_by_permission(auth_client):
    assert len(REPORTS) == 13
    admin, _ = auth_client("SUPER_ADMIN")
    assert len(admin.get(BASE).json()["data"]) == 13
    operator, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    keys = {r["key"] for r in operator.get(BASE).json()["data"]}
    assert "weighbridge" in keys and "farmer-payments" not in keys
    farmer, _ = auth_client("FARMER")
    assert farmer.get(BASE).status_code == 403


def test_report_permissions_follow_modules(auth_client, supply):
    operator, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    assert operator.get(f"{BASE}farmer-payments/").status_code == 403
    assert operator.get(f"{BASE}farmer-payments/export/", {"file_format": "csv"}).status_code == 403
    assert operator.get(f"{BASE}weighbridge/").status_code == 200
    assert operator.get(f"{BASE}nope/").status_code == 404


def test_farmer_supply_totals_match_the_deliveries(auth_client, supply):
    client, _ = auth_client("SUPER_ADMIN")
    body = run(client, "farmer-supply")
    rows = body["data"]["rows"]
    assert [(r["farmer"], r["deliveries"], r["accepted_qtl"]) for r in rows] == [
        ("Ganesh Rao Patil", 2, "155.50"),
        ("Sita Devi", 1, "80.00"),
    ]
    accepted = sum(d.accepted_weight_kg for d in CaneDelivery.objects.filter(status="ACCEPTED"))
    assert (
        body["data"]["totals"]
        == {"deliveries": 3, "accepted_qtl": f"{accepted / 100:.2f}"}
        == {
            "deliveries": 3,
            "accepted_qtl": "235.50",
        }
    )
    assert rows[0]["first_received"] == (today() - dt.timedelta(days=2)).isoformat()


def test_received_date_boundaries_are_inclusive(auth_client, supply):
    client, _ = auth_client("SUPER_ADMIN")
    yesterday = (today() - dt.timedelta(days=1)).isoformat()
    only_yesterday = run(client, "farmer-supply", date_from=yesterday, date_to=yesterday)["data"]
    assert only_yesterday["totals"] == {"deliveries": 1, "accepted_qtl": "55.50"}
    from_yesterday = run(client, "farmer-supply", date_from=yesterday)["data"]
    assert from_yesterday["totals"]["accepted_qtl"] == "135.50"  # yesterday + today
    until_yesterday = run(client, "farmer-supply", date_to=yesterday)["data"]
    assert until_yesterday["totals"]["accepted_qtl"] == "155.50"
    bad = client.get(f"{BASE}farmer-supply/", {"date_from": yesterday, "date_to": "2000-01-01"})
    assert bad.status_code == 400 and "date_to" in bad.json()["error"]["fields"]
    assert client.get(f"{BASE}farmer-supply/", {"date_from": "23-12-2026"}).status_code == 400


def test_location_and_farmer_filters(auth_client, supply, other_village):
    client, _ = auth_client("SUPER_ADMIN")
    sita = run(client, "farmer-supply", village=other_village.pk)["data"]
    assert sita["totals"]["accepted_qtl"] == "80.00"
    assert sita["applied"] == [{"key": "village", "label": "Village", "value": "Uchgaon"}]
    ganesh = run(client, "daily-deliveries", farmer=supply["ganesh"].pk)
    assert ganesh["meta"]["pagination"]["total"] == 2
    assert client.get(f"{BASE}farmer-supply/", {"village": 999999}).status_code == 400
    same_taluka = run(client, "farmer-supply", taluka=other_village.taluka_id)["data"]
    assert same_taluka["totals"]["accepted_qtl"] == "235.50"  # both villages are in Karveer


def test_daily_deliveries_use_the_gate_date_and_count_statuses(auth_client, supply, make_arrived):
    open_one = make_arrived()
    CaneDelivery.objects.filter(pk=open_one.pk).update(delivery_date=today() - dt.timedelta(days=5))
    client, _ = auth_client("SUPER_ADMIN")
    body = run(client, "daily-deliveries")
    assert body["meta"]["pagination"]["total"] == 4
    summary = {s["label"]: s["value"] for s in body["data"]["summary"]}
    assert summary["Accepted"] == 3 and summary["Arrived at factory"] == 1
    assert body["data"]["totals"] == {"accepted_qtl": "235.50"}  # the arrived one adds nothing
    assert body["data"]["rows"][0]["status"] == "Arrived at factory"  # oldest first
    five_days = (today() - dt.timedelta(days=5)).isoformat()
    only = run(client, "daily-deliveries", date_from=five_days, date_to=five_days)
    assert only["meta"]["pagination"]["total"] == 1
    assert run(client, "daily-deliveries", delivery_status="ACCEPTED")["meta"]["pagination"]["total"] == 3


def test_paging_keeps_totals_for_all_rows(auth_client, supply):
    client, _ = auth_client("SUPER_ADMIN")
    page = run(client, "daily-deliveries", page_size=1, page=2)
    assert len(page["data"]["rows"]) == 1
    assert page["meta"]["pagination"] == {"page": 2, "page_size": 1, "total": 3, "total_pages": 3}
    assert page["data"]["totals"]["accepted_qtl"] == "235.50"


def test_monthly_and_annual_group_by_received_date(auth_client, supply):
    d1, d2, d3 = supply["deliveries"]
    received_on(d1, dt.date(2026, 3, 31))  # financial year 2025-26
    received_on(d2, dt.date(2026, 4, 1))  # financial year 2026-27
    received_on(d3, dt.date(2026, 4, 30))
    client, _ = auth_client("SUPER_ADMIN")
    monthly = run(client, "monthly-procurement")["data"]["rows"]
    assert [(r["month"], r["deliveries"], r["accepted_qtl"]) for r in monthly] == [
        ("Mar 2026", 1, "100.00"),
        ("Apr 2026", 2, "135.50"),
    ]
    assert monthly[1]["farmers"] == 2 and monthly[1]["average_qtl"] == "67.75"
    annual = run(client, "annual-procurement")["data"]
    assert [(r["financial_year"], r["accepted_qtl"]) for r in annual["rows"]] == [
        ("2025-26", "100.00"),
        ("2026-27", "135.50"),
    ]
    assert annual["rows"][0]["variety"] == "Co 0238 · Karan 4"


def test_registrations_and_village_counts(auth_client, make_farmer, village, other_village):
    make_farmer(approve_now=True, full_name="Asha Patil")
    make_farmer(full_name="Ravi Patil")  # pending
    make_farmer(full_name="Meena Devi", village=other_village)
    client, _ = auth_client("SUPER_ADMIN")
    regs = run(client, "farmer-registrations")
    assert regs["meta"]["pagination"]["total"] == 3
    summary = {s["label"]: s["value"] for s in regs["data"]["summary"]}
    assert summary == {"Registrations": 3, "Approved": 1, "Awaiting review": 2, "Rejected": 0, "Suspended": 0}
    assert run(client, "farmer-registrations", farmer_status="APPROVED")["meta"]["pagination"]["total"] == 1
    tomorrow = (today() + dt.timedelta(days=1)).isoformat()
    assert run(client, "farmer-registrations", date_from=tomorrow)["meta"]["pagination"]["total"] == 0
    assert run(client, "farmer-registrations", date_to=today().isoformat())["meta"]["pagination"]["total"] == 3

    villages = run(client, "village-farmers")["data"]
    assert [(r["village"], r["farmers"], r["approved"], r["awaiting"]) for r in villages["rows"]] == [
        ("Kalamba", 2, 1, 1),
        ("Uchgaon", 1, 0, 1),
    ]
    assert villages["totals"]["farmers"] == 3


@pytest.fixture
def money(make_rate, supply, accountant, approver, season):
    """Rate ₹3400/t → Ganesh 155.50 qtl = ₹52,870.00, Sita 80 qtl = ₹27,200.00."""
    make_rate("3400.00")
    credits.post_credits(accountant, season_id=season.pk)
    ganesh, sita = supply["ganesh"], supply["sita"]
    paid, _ = payments.prepare(accountant, ganesh, {"amount": Decimal("20000")})
    payments.approve(approver, paid)
    payments.record_paid(accountant, paid, "UTR5551234", today())
    waiting, _ = payments.prepare(accountant, ganesh, {"amount": Decimal("5000")})
    advance = entries.create(
        accountant,
        "advance",
        {"farmer": sita, "amount": Decimal("2000"), "advance_date": today(), "reason": "Seed money"},
    )
    entries.approve(approver, advance)
    return {"paid": paid, "waiting": waiting, "advance": advance, **supply}


def test_pending_payments_match_the_ledger(auth_client, money):
    client, _ = auth_client("ACCOUNTS_MANAGER")
    body = run(client, "pending-payments")["data"]
    rows = {r["farmer"]: r for r in body["rows"]}
    assert rows["Ganesh Rao Patil"]["cane_amount"] == "52870.00"
    assert rows["Ganesh Rao Patil"]["paid"] == "20000.00"
    assert rows["Ganesh Rao Patil"]["balance"] == "32870.00"
    assert rows["Ganesh Rao Patil"]["in_payment"] == "5000.00"
    assert rows["Ganesh Rao Patil"]["to_pay"] == "27870.00"
    assert rows["Sita Devi"]["advances"] == "2000.00" and rows["Sita Devi"]["balance"] == "25200.00"
    assert body["totals"]["balance"] == "58070.00"
    # Before anything was credited, nobody was owed anything.
    earlier = run(client, "pending-payments", date_to=(today() - dt.timedelta(days=30)).isoformat())["data"]
    assert earlier["rows"] == []


def test_payment_report_and_ledger_statement(auth_client, money):
    client, _ = auth_client("ACCOUNTS_MANAGER")
    pays = run(client, "farmer-payments")["data"]
    assert pays["totals"] == {"amount": "25000.00"}
    summary = {s["label"]: s["value"] for s in pays["summary"]}
    assert summary["Paid"] == "20000.00" and summary["Waiting for approval or the bank"] == "5000.00"
    assert len(run(client, "farmer-payments", payment_status="PAID")["data"]["rows"]) == 1

    missing = client.get(f"{BASE}ledger-statement/")
    assert missing.status_code == 400 and "farmer" in missing.json()["error"]["fields"]
    ledger = run(client, "ledger-statement", farmer=money["ganesh"].pk)["data"]
    assert [r["type"] for r in ledger["rows"]] == ["Cane supply", "Cane supply", "Payment"]
    assert ledger["rows"][-1]["balance"] == "32870.00"
    assert ledger["totals"] == {"credit": "52870.00", "debit": "20000.00"}

    advances = run(client, "advances")["data"]
    assert advances["totals"] == {"amount": "2000.00"} and advances["rows"][0]["status"] == "Approved"


def test_season_comparison_shows_money_only_to_finance(auth_client, money):
    finance, _ = auth_client("ACCOUNTS_MANAGER")
    rows = run(finance, "season-comparison")["data"]["rows"]
    assert rows[0]["accepted_qtl"] == "235.50" and rows[0]["cane_amount"] == "80070.00"
    # The payment was prepared without a season, so it is shown on its own line, not hidden.
    assert rows[0]["paid"] == "0.00"
    assert rows[1]["season"] == "Not linked to a season" and rows[1]["paid"] == "20000.00"
    operator, _ = auth_client("WEIGHBRIDGE_OPERATOR")  # sees cane, not money
    data = run(operator, "season-comparison")["data"]
    cols = [c["key"] for c in data["columns"]]
    assert "accepted_qtl" in cols and "cane_amount" not in cols and "paid" not in cols
    assert all("paid" not in r for r in data["rows"]) and len(data["rows"]) == 1


def test_weighbridge_report_counts_completed_weighments(auth_client, supply):
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    body = run(client, "weighbridge")["data"]
    assert len(body["rows"]) == 3  # three days
    assert body["totals"]["weighments"] == 3 and body["totals"]["net_qtl"] == "235.50"
    assert body["totals"]["manual"] == 3  # the fixtures weigh by hand


# --------------------------------------------------------------------------- exports
def test_csv_export_has_factory_header_rows_and_totals(auth_client, supply, admin):
    FactoryProfile.objects.create(pk=1, name="Shree Test Sahakari Sakhar Karkhana", gstin="27AAAAA0000A1Z5")
    client, user = auth_client("SUPER_ADMIN")
    r = client.get(f"{BASE}farmer-supply/export/", {"file_format": "csv"})
    assert r.status_code == 200 and r["Content-Disposition"].startswith('attachment; filename="farmer-supply-')
    lines = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert lines[0] == ["Shree Test Sahakari Sakhar Karkhana"]
    assert ["GSTIN 27AAAAA0000A1Z5"] in lines and ["Farmer-wise cane supply"] in lines
    head = lines.index(
        ["Farmer ID", "Farmer", "Village", "Deliveries", "Cane received (qtl)", "First received", "Last received"]
    )
    body = lines[head + 1 : head + 3]
    assert [row[1] for row in body] == ["Ganesh Rao Patil", "Sita Devi"]
    assert lines[head + 3][:5] == ["Total", "", "", "3", "235.50"]
    log = AuditLog.objects.get(action=AuditAction.REPORT_EXPORTED)
    assert log.actor == user and log.changes["format"] == "csv" and log.changes["rows"] == 2


def test_excel_export_keeps_numbers_numeric(auth_client, supply):
    client, _ = auth_client("SUPER_ADMIN")
    r = client.get(f"{BASE}daily-deliveries/export/", {"file_format": "xlsx"})
    assert r.status_code == 200
    ws = load_workbook(io.BytesIO(r.content)).active
    values = [[c.value for c in row] for row in ws.iter_rows()]
    head = next(i for i, row in enumerate(values) if row[0] == "Date")
    assert values[head][-1] == "Accepted (qtl)"
    accepted = [row[-1] for row in values[head + 1 : head + 4]]
    assert all(isinstance(v, Decimal | float | int) for v in accepted)
    assert sum(Decimal(str(v)) for v in accepted) == Decimal("235.50")


def test_pdf_export_and_unsupported_format(auth_client, supply):
    client, _ = auth_client("SUPER_ADMIN")
    r = client.get(f"{BASE}monthly-procurement/export/", {"file_format": "pdf"})
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r["Content-Type"] == "application/pdf"
    assert client.get(f"{BASE}monthly-procurement/export/", {"file_format": "docx"}).status_code == 400


def test_export_neutralises_spreadsheet_formulas(auth_client, make_farmer):
    make_farmer(full_name='=HYPERLINK("http://evil","x")')
    client, _ = auth_client("SUPER_ADMIN")
    r = client.get(f"{BASE}farmer-registrations/export/", {"file_format": "csv"})
    text = r.content.decode("utf-8-sig")
    assert "'=HYPERLINK" in text and "\n=HYPERLINK" not in text and ",=HYPERLINK" not in text
    x = client.get(f"{BASE}farmer-registrations/export/", {"file_format": "xlsx"})
    cells = [c.value for row in load_workbook(io.BytesIO(x.content)).active.iter_rows() for c in row]
    assert not any(isinstance(v, str) and v.startswith("=") for v in cells)


def test_export_row_cap(auth_client, supply, monkeypatch):
    monkeypatch.setattr("apps.reports.services.engine.EXPORT_MAX_ROWS", 2)
    client, _ = auth_client("SUPER_ADMIN")
    r = client.get(f"{BASE}daily-deliveries/export/", {"file_format": "csv"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "too_many_rows"


def test_viewing_needs_view_but_exporting_needs_export(auth_client, supply, make_user):
    from apps.accounts.models import Permission, UserPermissionOverride

    client, user = auth_client("REGISTRATION_OFFICER")
    assert client.get(f"{BASE}farmer-registrations/").status_code == 200
    deny = Permission.objects.get(code="farmers.export")
    UserPermissionOverride.objects.create(user=user, permission=deny, effect="DENY")
    user.clear_permission_cache()
    assert client.get(f"{BASE}farmer-registrations/export/", {"file_format": "csv"}).status_code == 403
    catalogue = {r["key"]: r for r in client.get(BASE).json()["data"]}
    assert catalogue["farmer-registrations"]["can_export"] is False
