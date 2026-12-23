import datetime as dt
import io
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from apps.audit.models import AuditAction, AuditLog
from apps.finance.services import credits, payments
from apps.reports.models import FactoryProfile
from apps.reports.services.analytics import financial_year_start
from apps.weighbridge.models import Weighment

pytestmark = pytest.mark.django_db
OVERVIEW = "/api/v1/analytics/overview/"
FACTORY = "/api/v1/settings/factory/"


def png(name="logo.png"):
    buffer = io.BytesIO()
    Image.new("RGB", (40, 40), (20, 120, 60)).save(buffer, "PNG")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


def test_financial_year_starts_in_april():
    assert financial_year_start(dt.date(2026, 3, 31)) == dt.date(2025, 4, 1)
    assert financial_year_start(dt.date(2026, 4, 1)) == dt.date(2026, 4, 1)


def test_overview_figures_come_from_the_records(
    auth_client, make_farmer, make_accepted, make_rate, accountant, approver, season, farmer
):
    make_farmer(full_name="Pending One")
    today = timezone.localdate()
    d1 = make_accepted("10000")  # today, 100 qtl
    d2 = make_accepted("4000")  # moved to yesterday, 40 qtl
    Weighment.objects.filter(delivery=d2).update(confirmed_on=today - dt.timedelta(days=1))
    make_rate("3000.00")
    credits.post_credits(accountant, season_id=season.pk)  # ₹42,000.00 owed
    p, _ = payments.prepare(accountant, farmer, {"amount": Decimal("12000")})
    payments.approve(approver, p)
    payments.record_paid(accountant, p, "UTR8080808", today)

    client, _ = auth_client("SUPER_ADMIN")
    data = client.get(OVERVIEW).json()["data"]
    assert data["farmers"]["active"] == 1 and data["farmers"]["pending"] == 1
    cane = data["cane"]
    assert cane["today"] == {"deliveries": 1, "quintals": "100.00"}
    assert cane["season"] == {"deliveries": 2, "quintals": "140.00"}
    assert len(cane["daily"]) == 30 and cane["daily"][-1]["quintals"] == "100.00"
    assert cane["daily"][-2]["quintals"] == "40.00" and cane["daily"][0]["quintals"] == "0.00"
    assert cane["villages"]["rows"][0] == {"village": "Kalamba", "farmers": 1, "deliveries": 2, "quintals": "140.00"}
    assert sum(Decimal(m["quintals"]) for m in cane["monthly"]) == Decimal(cane["financial_year"]["quintals"])
    fin = data["finance"]
    assert fin["payable"] == {"farmers": 1, "amount": "30000.00"}
    assert fin["paid_total"] == "12000.00" and fin["paid_this_month"] == "12000.00"
    assert data["weighbridge"]["completed_today"] == 1 and data["weighbridge"]["net_today_quintals"] == "100.00"
    assert d1.pk  # used


def test_overview_sections_follow_permissions(auth_client):
    operator, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    data = operator.get(OVERVIEW).json()["data"]
    assert "weighbridge" in data and "finance" not in data
    accountant, _ = auth_client("ACCOUNTANT")
    assert "finance" in accountant.get(OVERVIEW).json()["data"]
    farmer, _ = auth_client("FARMER")
    assert farmer.get(OVERVIEW).status_code == 403


def test_factory_profile_is_edited_by_administrators_only(auth_client):
    staff, _ = auth_client("ACCOUNTANT")
    assert staff.get(FACTORY).json()["data"]["name"] == ""  # nothing invented
    assert staff.put(FACTORY, {"name": "X"}, format="json").status_code == 403

    admin, user = auth_client("SUPER_ADMIN")
    bad = admin.put(FACTORY, {"gstin": "12345"}, format="json")
    assert bad.status_code == 400 and "gstin" in bad.json()["error"]["fields"]
    r = admin.put(
        FACTORY,
        {"name": "Shree Sakhar Karkhana", "address": "Kolhapur", "gstin": "27aaaaa0000a1z5", "phone": "0231 2650000"},
        format="json",
    )
    assert r.status_code == 200, r.content
    assert r.json()["data"]["gstin"] == "27AAAAA0000A1Z5"
    assert FactoryProfile.load().display_name == "Shree Sakhar Karkhana"
    assert AuditLog.objects.filter(action=AuditAction.FACTORY_PROFILE_SAVED, actor=user).exists()


def test_logo_upload_is_checked_and_served_to_staff(auth_client, settings, tmp_path):
    settings.PRIVATE_MEDIA_ROOT = str(tmp_path)
    admin, _ = auth_client("SUPER_ADMIN")
    fake = SimpleUploadedFile("logo.png", b"<script>alert(1)</script>", content_type="image/png")
    assert admin.put(FACTORY, {"logo": fake}, format="multipart").status_code == 400
    r = admin.put(FACTORY, {"logo": png()}, format="multipart")
    assert r.status_code == 200 and r.json()["data"]["has_logo"] is True
    logo = admin.get(f"{FACTORY}logo/")
    assert logo.status_code == 200 and logo["Content-Type"] in ("image/png", "image/jpeg")
    pdf = admin.get("/api/v1/reports/farmer-registrations/export/", {"file_format": "pdf"})
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    farmer, _ = auth_client("FARMER")
    assert farmer.get(f"{FACTORY}logo/").status_code == 403
    assert admin.put(FACTORY, {"remove_logo": "true"}, format="multipart").json()["data"]["has_logo"] is False
