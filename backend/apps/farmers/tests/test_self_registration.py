import pytest
from rest_framework.test import APIClient

from apps.accounts.models import OTPRequest
from apps.farmers.models import DocumentStatus, Farmer, FarmerStatus, RegistrationSource

from .conftest import next_account, next_mobile, png_bytes, sms_code, upload

pytestmark = pytest.mark.django_db
BASE = "/api/v1/registration/"


def form(village, **overrides):
    data = {
        "full_name": "Sakharam Dnyanu Jadhav",
        "relation_type": "FATHER",
        "relative_name": "Dnyanu Jadhav",
        "gender": "MALE",
        "address_line": "Near school",
        "village": village.pk,
        "pincode": "416007",
        "account_holder_name": "Sakharam Jadhav",
        "account_number": next_account(),
        "ifsc": "sbin0001234",
        "bank_name": "State Bank of India",
    }
    data.update(overrides)
    return data


def files():
    return {
        "doc_ID_PROOF": upload("aadhaar-masked.jpg"),
        "doc_BANK_PROOF": upload("passbook.png", png_bytes(), "image/png"),
    }


@pytest.fixture
def client():
    return APIClient(REMOTE_ADDR="10.0.0.9")


def verified_token(client, outbox, mobile):
    r = client.post(BASE + "otp/request/", {"mobile": mobile}, format="json")
    assert r.status_code == 200, r.content
    r = client.post(BASE + "otp/verify/", {"mobile": mobile, "code": sms_code(outbox, mobile)}, format="json")
    assert r.status_code == 200, r.content
    return r.json()["data"]


def test_full_self_registration_creates_pending_application(
    client, sms_outbox, village, django_capture_on_commit_callbacks
):
    mobile = next_mobile()
    verified = verified_token(client, sms_outbox, mobile)
    assert verified["application"] is None

    with django_capture_on_commit_callbacks(execute=True):  # the SMS is queued after the commit
        r = client.post(
            BASE,
            {**form(village), **files()},
            format="multipart",
            HTTP_X_REGISTRATION_TOKEN=verified["registration_token"],
        )
    assert r.status_code == 201, r.content
    body = r.json()["data"]
    assert body["status"] == "PENDING" and body["application_ref"].startswith("APP-")
    assert body["farmer_code"] is None  # assigned only on approval

    farmer = Farmer.objects.get(mobile=mobile)
    assert farmer.source == RegistrationSource.SELF
    assert farmer.is_mobile_verified is True
    assert farmer.user is None  # no account until approved
    assert farmer.bank_account.ifsc == "SBIN0001234"
    assert farmer.bank_account.is_verified is False
    assert sorted(farmer.documents.values_list("doc_type", flat=True)) == ["BANK_PROOF", "ID_PROOF"]
    assert set(farmer.documents.values_list("status", flat=True)) == {DocumentStatus.PENDING}
    assert farmer.status_history.get().to_status == FarmerStatus.PENDING
    assert any("has been received" in m["message"] for m in sms_outbox if m["to"] == mobile)


def test_submission_requires_a_verified_mobile(client, village):
    r = client.post(BASE, {**form(village), **files()}, format="multipart")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "registration_token_invalid"
    r = client.post(BASE, {**form(village), **files()}, format="multipart", HTTP_X_REGISTRATION_TOKEN="forged")
    assert r.status_code == 401


def test_token_cannot_be_forged_for_another_number(client, sms_outbox, village):
    verified = verified_token(client, sms_outbox, next_mobile())
    tampered = verified["registration_token"][:-2] + "xx"
    r = client.post(BASE, {**form(village), **files()}, format="multipart", HTTP_X_REGISTRATION_TOKEN=tampered)
    assert r.status_code == 401


def test_wrong_code_is_rejected_and_locks_after_three_attempts(client, sms_outbox):
    mobile = next_mobile()
    client.post(BASE + "otp/request/", {"mobile": mobile}, format="json")
    for _ in range(3):
        r = client.post(BASE + "otp/verify/", {"mobile": mobile, "code": "000000"}, format="json")
        assert r.status_code == 400
    assert r.json()["error"]["code"] == "otp_locked"
    real = sms_code(sms_outbox, mobile)
    r = client.post(BASE + "otp/verify/", {"mobile": mobile, "code": real}, format="json")
    assert r.status_code == 400  # the locked code no longer works
    assert OTPRequest.objects.filter(destination=mobile, user__isnull=True).count() == 1


def test_code_resend_has_a_cooldown(client):
    mobile = next_mobile()
    assert client.post(BASE + "otp/request/", {"mobile": mobile}, format="json").status_code == 200
    r = client.post(BASE + "otp/request/", {"mobile": mobile}, format="json")
    assert r.status_code == 429 and r.json()["error"]["code"] == "otp_cooldown"


def test_required_documents_and_fields_are_reported_together(client, sms_outbox, village):
    verified = verified_token(client, sms_outbox, next_mobile())
    r = client.post(
        BASE,
        form(village, ifsc="BAD", pincode="12", full_name="R2D2"),
        format="multipart",
        HTTP_X_REGISTRATION_TOKEN=verified["registration_token"],
    )
    assert r.status_code == 400
    fields = r.json()["error"]["fields"]
    for key in ("ifsc", "pincode", "full_name", "doc_ID_PROOF", "doc_BANK_PROOF"):
        assert key in fields, fields
    assert not Farmer.objects.exists()


def _stored_files(settings):
    root = settings.PRIVATE_MEDIA_ROOT
    return {p for p in root.rglob("*") if p.is_file()} if root.exists() else set()


def test_invalid_document_rolls_back_everything(client, sms_outbox, village, settings):
    verified = verified_token(client, sms_outbox, next_mobile())
    before = _stored_files(settings)
    # The first document is valid and gets written to disk before the second one fails.
    bad = {
        "doc_ID_PROOF": upload(),
        "doc_BANK_PROOF": upload("cheque.exe", b"MZ\x90\x00 not a document", "application/octet-stream"),
    }
    r = client.post(
        BASE, {**form(village), **bad}, format="multipart", HTTP_X_REGISTRATION_TOKEN=verified["registration_token"]
    )
    assert r.status_code == 400
    assert "doc_BANK_PROOF" in r.json()["error"]["fields"]
    assert not Farmer.objects.exists()
    assert _stored_files(settings) == before  # the already-written file was removed again


def test_already_registered_mobile_is_told_after_verification(client, sms_outbox, village, make_farmer):
    farmer = make_farmer(source=RegistrationSource.SELF)
    verified = verified_token(client, sms_outbox, farmer.mobile)
    assert verified["application"]["application_ref"] == farmer.application_ref
    assert verified["application"]["status"] == "PENDING"
    r = client.post(
        BASE, {**form(village), **files()}, format="multipart", HTTP_X_REGISTRATION_TOKEN=verified["registration_token"]
    )
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_registered"


def test_mobile_of_a_staff_account_cannot_register(client, sms_outbox, village, make_user):
    staff = make_user("ACCOUNTANT", mobile=next_mobile())
    verified = verified_token(client, sms_outbox, staff.mobile)
    r = client.post(
        BASE, {**form(village), **files()}, format="multipart", HTTP_X_REGISTRATION_TOKEN=verified["registration_token"]
    )
    assert r.status_code == 409


def test_status_check_needs_the_token(client, sms_outbox, village, make_farmer):
    farmer = make_farmer(source=RegistrationSource.SELF)
    assert client.get(BASE + "status/").status_code == 401
    verified = verified_token(client, sms_outbox, farmer.mobile)
    r = client.get(BASE + "status/", HTTP_X_REGISTRATION_TOKEN=verified["registration_token"])
    assert r.status_code == 200
    assert r.json()["data"]["status"] == "PENDING"


def test_rejected_applicant_may_apply_again(client, sms_outbox, village, make_farmer, make_user):
    from apps.farmers.services import lifecycle

    old = make_farmer(source=RegistrationSource.SELF)
    lifecycle.reject(make_user("SUPER_ADMIN"), old, "Documents were not readable.")
    verified = verified_token(client, sms_outbox, old.mobile)
    assert verified["application"]["status"] == "REJECTED"
    assert verified["application"]["reason"] == "Documents were not readable."
    r = client.post(
        BASE, {**form(village), **files()}, format="multipart", HTTP_X_REGISTRATION_TOKEN=verified["registration_token"]
    )
    assert r.status_code == 201, r.content
    assert Farmer.objects.filter(mobile=old.mobile).count() == 2


def test_locations_are_public_for_the_wizard(client, village):
    states = client.get("/api/v1/locations/states/").json()["data"]
    assert any(s["name"] == "Maharashtra" for s in states)
    mh = next(s for s in states if s["code"] == "MH")
    districts = client.get(f"/api/v1/locations/districts/?state={mh['id']}").json()["data"]
    assert len(districts) == 36
    talukas = client.get(f"/api/v1/locations/talukas/?district={village.taluka.district_id}").json()["data"]
    assert [t["name"] for t in talukas] == ["Karveer"]
    villages = client.get(f"/api/v1/locations/villages/?taluka={village.taluka_id}").json()["data"]
    assert villages[0]["name"] == "Kalamba" and villages[0]["district_name"] == "Kolhapur"
    # An unfiltered village list is never returned.
    assert client.get("/api/v1/locations/villages/").json()["data"] == []
    # A stale bearer token does not break public reads.
    stale = APIClient(HTTP_AUTHORIZATION="Bearer expired.token.value")
    assert stale.get("/api/v1/locations/states/").status_code == 200
