"""Phase 6: the farmer's own portal — isolation, dashboard, slips, statements, change requests,
complaints and help."""

import datetime as dt
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.audit.models import AuditAction, AuditLog
from apps.farmers.models import ChangeRequestStatus, ProfileChangeRequest
from apps.farmers.tests.conftest import jpeg_bytes, next_account
from apps.farmers.tests.test_access import farmer_client
from apps.finance.services import credits, payments
from apps.support.models import Complaint, ComplaintStatus, PortalContact

pytestmark = pytest.mark.django_db
ME = "/api/v1/farmer/me/"


def photo(name="photo.jpg"):
    return SimpleUploadedFile(name, jpeg_bytes(), content_type="image/jpeg")


@pytest.fixture
def account(make_rate, make_accepted, accountant, approver, season, farmer, django_capture_on_commit_callbacks):
    """The approved farmer with an accepted, priced delivery and a paid part payment."""
    make_rate("3400.00")
    with django_capture_on_commit_callbacks(execute=True):  # notifications go out after commit
        delivery = make_accepted("12000", for_farmer=farmer)  # 12 t → ₹40,800.00
        credits.post_credits(accountant, season_id=season.pk)
        payment, _ = payments.prepare(accountant, farmer, {"amount": Decimal("10000")})
        payments.approve(approver, payment)
        payments.record_paid(accountant, payment, "UTR4455", timezone.localdate())
    return farmer, delivery, payment


@pytest.fixture
def other(make_farmer, make_accepted, accountant, approver, season, make_land):
    """A second farmer with the same kinds of records."""
    farmer = make_farmer(approve_now=True, full_name="Sita Devi")
    land = make_land(farmer, survey="999")
    delivery = make_accepted("8000", for_farmer=farmer)
    credits.post_credits(accountant, season_id=season.pk)
    payment, _ = payments.prepare(accountant, farmer, {"amount": Decimal("1000")})
    payments.approve(approver, payment)
    payments.record_paid(accountant, payment, "UTR9911", timezone.localdate())
    client = farmer_client(farmer)
    assert client.post(f"{ME}documents/", {"doc_type": "PHOTO", "file": photo()}, format="multipart").status_code == 201
    complaint = client.post(
        f"{ME}complaints/",
        {
            "category": "PAYMENT",
            "subject": "Payment late",
            "description": "My payment has not come yet.",
            "files": [photo()],
        },
        format="multipart",
    ).json()["data"]
    request = client.post(
        f"{ME}change-requests/", {"full_name": "Sita Kumari Devi", "reason": "Name as per Aadhaar"}, format="json"
    ).json()["data"]
    return {
        "farmer": farmer,
        "land": land,
        "delivery": delivery,
        "payment": payment,
        "complaint": complaint,
        "request": request,
        "document": farmer.documents.first(),
    }


# --------------------------------------------------------------------------- isolation
def test_a_farmer_never_reaches_another_farmers_records(account, other):
    farmer, _, _ = account
    client = farmer_client(farmer)
    o = other
    complaint_id = o["complaint"]["id"]
    attachment_id = Complaint.objects.get(pk=complaint_id).attachments.first().pk
    for url in [
        f"{ME}deliveries/{o['delivery'].pk}/",
        f"{ME}payments/{o['payment'].pk}/receipt/",
        f"{ME}complaints/{complaint_id}/",
        f"{ME}complaints/{complaint_id}/attachments/{attachment_id}/",
    ]:
        assert client.get(url).status_code == 404, url
    for url, body in [
        (f"{ME}complaints/{complaint_id}/reply/", {"body": "hello"}),
        (f"{ME}complaints/{complaint_id}/close/", {}),
        (f"{ME}complaints/{complaint_id}/reopen/", {"reason": "Still not fixed"}),
        (f"{ME}change-requests/{o['request']['id']}/cancel/", {}),
    ]:
        assert client.post(url, body, format="json").status_code == 404, url
    # Lists and summaries contain only the signed-in farmer's own data.
    assert all(d["id"] != o["delivery"].pk for d in client.get(f"{ME}deliveries/").json()["data"])
    assert all(plot["survey_number"] != "999" for plot in client.get(f"{ME}land/").json()["data"])
    assert client.get(f"{ME}complaints/").json()["meta"]["pagination"]["total"] == 0
    assert client.get(f"{ME}change-requests/").json()["data"] == []
    assert client.get(f"{ME}finance/").json()["data"]["balance"] == "30800.00"
    ledger = client.get(f"{ME}ledger/").json()["data"]
    assert all("Sita" not in line["description"] for line in ledger) and len(ledger) == 2
    assert client.get(f"{ME}documents/{o['document'].pk}/file/").status_code == 404
    # A complaint cannot point at another farmer's delivery or payment.
    r = client.post(
        f"{ME}complaints/",
        {
            "category": "DELIVERY",
            "subject": "Weighment",
            "description": "Check this delivery please.",
            "delivery": o["delivery"].pk,
        },
        format="multipart",
    )
    assert r.status_code == 404
    # Staff APIs stay closed to farmers.
    for url in (
        "/api/v1/complaints/",
        "/api/v1/farmer-change-requests/",
        "/api/v1/finance/ledger/?farmer=1",
        "/api/v1/portal/contact/",
    ):
        assert client.get(url).status_code == 403, url


# --------------------------------------------------------------------------- dashboard, deliveries, statements
def test_dashboard_shows_only_real_figures(account):
    farmer, delivery, _ = account
    data = farmer_client(farmer).get(f"{ME}dashboard/").json()["data"]
    assert data["farmer"]["farmer_code"] == farmer.farmer_code and data["farmer"]["status"] == "APPROVED"
    assert data["supply"] == {"deliveries": 1, "accepted_deliveries": 1, "accepted_kg": "12000.000"}
    assert (
        data["money"]["total_payable"] == "40800.00"
        and data["money"]["received"] == "10000.00"
        and data["money"]["balance"] == "30800.00"
    )
    assert data["recent_deliveries"][0]["delivery_number"] == delivery.delivery_number
    assert data["notifications"]["unread"] >= 1  # "Cane delivery weighed"


def test_dashboard_for_a_new_farmer_is_empty_not_invented(make_farmer):
    farmer = make_farmer(approve_now=True)
    data = farmer_client(farmer).get(f"{ME}dashboard/").json()["data"]
    assert data["supply"]["deliveries"] == 0 and data["money"]["balance"] == "0.00" and data["recent_deliveries"] == []


def test_delivery_detail_has_the_weighment_slip_without_staff_details(account):
    farmer, delivery, _ = account
    data = farmer_client(farmer).get(f"{ME}deliveries/{delivery.pk}/").json()["data"]
    w = data["weighment"]
    assert (
        w["slip_number"].startswith("WS-")
        and w["gross_kg"] == "24560.000"
        and w["net_kg"] == "12000.000"
        and w["manual"] is True
    )
    assert "gross_operator" not in str(data) and "notes" not in str(w)


def test_statement_downloads(account, auth_client):
    farmer, _, _ = account
    client = farmer_client(farmer)
    pdf = client.get(f"{ME}statement/", {"file_format": "pdf"})
    assert pdf.status_code == 200 and pdf["Content-Type"] == "application/pdf" and pdf.content.startswith(b"%PDF")
    csv_text = client.get(f"{ME}statement/", {"file_format": "csv"}).content.decode("utf-8-sig")
    rows = csv_text.strip().splitlines()
    assert rows[0].startswith("Date,Type") and rows[-1].endswith("30800.00")
    assert AuditLog.objects.filter(action=AuditAction.STATEMENT_DOWNLOADED, entity_id=str(farmer.pk)).count() == 2
    staff, _ = auth_client("ACCOUNTANT")
    assert (
        staff.get(f"/api/v1/finance/farmers/{farmer.pk}/statement/download/", {"file_format": "pdf"}).status_code == 200
    )
    blocked, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    assert blocked.get(f"/api/v1/finance/farmers/{farmer.pk}/statement/download/").status_code == 403


# --------------------------------------------------------------------------- change requests
def test_change_request_is_applied_only_after_staff_approval(auth_client, farmer, other_village):
    client = farmer_client(farmer)
    r = client.post(
        f"{ME}change-requests/",
        {
            "full_name": "Ganesh R. Patil",
            "mobile": "9123456780",
            "village": other_village.pk,
            "reason": "Moved and corrected name",
            "document": photo("proof.jpg"),
        },
        format="multipart",
    )
    assert r.status_code == 201, r.content
    req = r.json()["data"]
    assert req["status"] == "PENDING" and req["changes"]["full_name"] == "Ganesh R. Patil" and req["document_id"]
    # Villages are stored by id; their names come along so both sides can read old and new.
    assert req["village_names"] == {
        str(other_village.pk): other_village.name,
        str(farmer.village_id): farmer.village.name,
    }
    farmer.refresh_from_db()
    assert farmer.full_name != "Ganesh R. Patil"  # nothing changes yet
    assert (
        client.post(
            f"{ME}change-requests/", {"full_name": "Other", "reason": "Second request"}, format="json"
        ).status_code
        == 409
    )

    farmers_staff, _ = auth_client("ACCOUNTANT")
    assert (
        farmers_staff.post(f"/api/v1/farmer-change-requests/{req['id']}/approve/", {}, format="json").status_code == 403
    )
    officer, _ = auth_client("REGISTRATION_OFFICER")
    r = officer.post(
        f"/api/v1/farmer-change-requests/{req['id']}/approve/", {"remarks": "Checked the proof"}, format="json"
    )
    assert r.status_code == 200 and r.json()["data"]["status"] == "APPROVED"
    farmer.refresh_from_db()
    farmer.user.refresh_from_db()
    assert farmer.full_name == "Ganesh R. Patil" and farmer.village_id == other_village.pk
    assert farmer.mobile == "9123456780" and farmer.user.mobile == "9123456780"  # the sign-in number follows


def test_bank_change_needs_verifying_again_and_numbers_stay_encrypted(auth_client, farmer):
    client = farmer_client(farmer)
    number = next_account()
    partial = client.post(f"{ME}change-requests/", {"account_number": number, "reason": "New bank"}, format="json")
    assert partial.status_code == 400
    body = {
        "account_holder_name": farmer.full_name,
        "account_number": number,
        "ifsc": "HDFC0001234",
        "bank_name": "HDFC Bank",
        "reason": "Old account closed",
    }
    req = client.post(f"{ME}change-requests/", body, format="json").json()["data"]
    stored = ProfileChangeRequest.objects.get(pk=req["id"])
    assert number not in str(stored.changes) + str(stored.bank_details) and stored.bank_details["last4"] == number[-4:]
    officer, _ = auth_client("REGISTRATION_OFFICER")
    officer.post(f"/api/v1/farmer-change-requests/{req['id']}/approve/", {}, format="json")
    farmer.refresh_from_db()
    assert farmer.bank_account.account_last4 == number[-4:] and farmer.bank_account.is_verified is False


def test_change_request_reject_cancel_and_no_op(auth_client, farmer):
    client = farmer_client(farmer)
    assert (
        client.post(
            f"{ME}change-requests/", {"full_name": farmer.full_name, "reason": "No change at all"}, format="json"
        ).status_code
        == 400
    )
    req = client.post(f"{ME}change-requests/", {"gender": "FEMALE", "reason": "Entered wrongly"}, format="json").json()[
        "data"
    ]
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert (
        officer.post(f"/api/v1/farmer-change-requests/{req['id']}/reject/", {"reason": "no"}, format="json").status_code
        == 400
    )
    r = officer.post(
        f"/api/v1/farmer-change-requests/{req['id']}/reject/", {"reason": "Aadhaar shows MALE"}, format="json"
    )
    assert r.json()["data"]["status"] == "REJECTED"
    again = client.post(
        f"{ME}change-requests/", {"gender": "FEMALE", "reason": "Please check again"}, format="json"
    ).json()["data"]
    assert client.post(f"{ME}change-requests/{again['id']}/cancel/").json()["data"]["status"] == "CANCELLED"
    assert ProfileChangeRequest.objects.filter(status=ChangeRequestStatus.PENDING).count() == 0


# --------------------------------------------------------------------------- complaints
def test_complaint_conversation_with_internal_notes_and_resolution(
    auth_client, account, sms_outbox, django_capture_on_commit_callbacks
):
    farmer, delivery, _ = account
    client = farmer_client(farmer)
    r = client.post(
        f"{ME}complaints/",
        {
            "category": "WEIGHMENT",
            "subject": "Tare looks too high",
            "description": "The empty weight of my trolley is wrong.",
            "delivery": delivery.pk,
            "files": [photo()],
        },
        format="multipart",
    )
    assert r.status_code == 201, r.content
    cid = r.json()["data"]["id"]
    assert r.json()["data"]["number"].startswith("CMP-") and len(r.json()["data"]["attachments"]) == 1

    staff, _ = auth_client("REGISTRATION_OFFICER")
    # The new complaint shows under "farmer replied" until a staff member opens it.
    assert [c["id"] for c in staff.get("/api/v1/complaints/", {"unread": "1"}).json()["data"]] == [cid]
    staff.get(f"/api/v1/complaints/{cid}/")
    assert staff.get("/api/v1/complaints/", {"unread": "1"}).json()["data"] == []
    with django_capture_on_commit_callbacks(execute=True):
        staff.post(
            f"/api/v1/complaints/{cid}/update/", {"body": "Checking CCTV first", "internal": True}, format="json"
        )
        staff.post(
            f"/api/v1/complaints/{cid}/update/",
            {"body": "We are checking the weighbridge record.", "status": "IN_PROGRESS"},
            format="json",
        )
    mine = client.get(f"{ME}complaints/{cid}/").json()["data"]
    bodies = [m["body"] for m in mine["messages"]]
    assert "Checking CCTV first" not in bodies and "We are checking the weighbridge record." in bodies
    assert mine["status"] == "IN_PROGRESS"
    assert farmer.user.notifications.filter(title__startswith="Complaint").exists()

    assert (
        staff.post(f"/api/v1/complaints/{cid}/update/", {"status": "RESOLVED"}, format="json").status_code == 400
    )  # needs an explanation
    with django_capture_on_commit_callbacks(execute=True):
        staff.post(
            f"/api/v1/complaints/{cid}/update/",
            {"status": "RESOLVED", "body": "Tare corrected to 8,100 kg."},
            format="json",
        )
    assert any("resolved" in m["message"] for m in sms_outbox if m["to"].endswith(farmer.mobile))

    # Reopen within the window, then the farmer closes it.
    assert client.get(f"{ME}complaints/{cid}/").json()["data"]["can_reopen"] is True
    assert (
        client.post(f"{ME}complaints/{cid}/reopen/", {"reason": "Still wrong on the slip"}, format="json").json()[
            "data"
        ]["status"]
        == "OPEN"
    )
    assert client.post(f"{ME}complaints/{cid}/close/").json()["data"]["status"] == "CLOSED"
    assert client.post(f"{ME}complaints/{cid}/reply/", {"body": "One more thing"}, format="json").status_code == 409


def test_reopen_window_expires(auth_client, farmer):
    client = farmer_client(farmer)
    cid = client.post(
        f"{ME}complaints/",
        {"category": "OTHER", "subject": "Question about rates", "description": "Which rate applies to my cane?"},
        format="multipart",
    ).json()["data"]["id"]
    staff, _ = auth_client("ACCOUNTS_MANAGER")
    staff.post(
        f"/api/v1/complaints/{cid}/update/", {"status": "RESOLVED", "body": "Explained on the phone."}, format="json"
    )
    Complaint.objects.filter(pk=cid).update(resolved_at=timezone.now() - dt.timedelta(days=16))
    r = client.post(f"{ME}complaints/{cid}/reopen/", {"reason": "Not explained yet"}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "reopen_expired"


def test_complaint_permissions_and_assignment(auth_client, farmer, make_user):
    cid = (
        farmer_client(farmer)
        .post(
            f"{ME}complaints/",
            {"category": "OTHER", "subject": "General help", "description": "How do I add my land?"},
            format="multipart",
        )
        .json()["data"]["id"]
    )
    viewer, _ = auth_client("ACCOUNTANT")
    assert viewer.get(f"/api/v1/complaints/{cid}/").status_code == 200
    assert viewer.post(f"/api/v1/complaints/{cid}/update/", {"body": "hi"}, format="json").status_code == 403
    officer, me = auth_client("REGISTRATION_OFFICER")
    accountant = make_user("ACCOUNTANT")
    assert (
        officer.post(f"/api/v1/complaints/{cid}/update/", {"assign_to": accountant.pk}, format="json").status_code
        == 400
    )  # cannot handle complaints
    r = officer.post(f"/api/v1/complaints/{cid}/update/", {"assign_to": me.pk}, format="json")
    assert r.json()["data"]["assigned_to_name"] == me.full_name
    assert officer.get("/api/v1/complaints/", {"assigned": "me"}).json()["meta"]["pagination"]["total"] == 1
    assert Complaint.objects.get(pk=cid).status == ComplaintStatus.OPEN


# --------------------------------------------------------------------------- help content
def test_help_content_is_managed_by_staff(auth_client, farmer):
    client = farmer_client(farmer)
    help_data = client.get(f"{ME}help/").json()["data"]
    assert help_data["contact"]["phone"] == "" and len(help_data["faqs"]) >= 5 and help_data["reopen_days"] == 15
    editor, _ = auth_client("FACTORY_MANAGER")
    r = editor.put(
        "/api/v1/portal/contact/",
        {"phone": "06254-123456", "email": "cane@factory.example", "office_hours": "Mon–Sat 9:00–17:00"},
        format="json",
    )
    assert r.status_code == 200
    assert client.get(f"{ME}help/").json()["data"]["contact"]["phone"] == "06254-123456"
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert officer.put("/api/v1/portal/contact/", {"phone": "1"}, format="json").status_code == 403
    faq = editor.post(
        "/api/v1/portal/faqs/",
        {"question": "When is the crushing season?", "answer": "From November.", "order": 1},
        format="json",
    ).json()["data"]
    editor.patch(f"/api/v1/portal/faqs/{faq['id']}/", {"is_active": False}, format="json")
    assert all(f["id"] != faq["id"] for f in client.get(f"{ME}help/").json()["data"]["faqs"])
    assert PortalContact.objects.count() == 1
