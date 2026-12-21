import pytest

from apps.accounts.models import User
from apps.audit.models import AuditAction, AuditLog
from apps.farmers.models import Farmer, FarmerStatus, RegistrationSource
from apps.farmers.services import documents, lifecycle

from .conftest import bank, next_account, next_mobile, sms_code, upload

pytestmark = pytest.mark.django_db
BASE = "/api/v1/farmers/"


def staff_payload(village, **overrides):
    data = {
        "full_name": "Kavita Sanjay Pawar",
        "relation_type": "HUSBAND",
        "relative_name": "Sanjay Pawar",
        "mobile": "+91 " + next_mobile(),
        "address_line": "Ward 3",
        "village": village.pk,
        "pincode": "416007",
        "account_holder_name": "Kavita Pawar",
        "account_number": next_account(),
        "ifsc": "BKID0000701",
        "bank_name": "Bank of India",
    }
    data.update(overrides)
    return data


# ------------------------------------------------------------------ staff registration
def test_officer_adds_farmer_who_goes_to_review(auth_client, village):
    client, officer = auth_client("REGISTRATION_OFFICER")
    r = client.post(BASE, staff_payload(village), format="json")
    assert r.status_code == 201, r.content
    body = r.json()["data"]
    assert body["status"] == "PENDING" and body["source"] == "STAFF"
    assert body["mobile"].isdigit() and len(body["mobile"]) == 10  # +91 prefix normalised
    assert body["bank_account"]["account_number_masked"].startswith("XXXXXX")
    assert "account_number" not in body["bank_account"]
    assert {i["code"] for i in body["requirements"]} == {"document_id_proof", "document_bank_proof", "bank_unverified"}
    assert AuditLog.objects.filter(action=AuditAction.FARMER_CREATED, actor=officer).exists()


def test_officer_cannot_approve_on_creation(auth_client, village):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(BASE, staff_payload(village, approve_now=True), format="json")
    assert r.status_code == 403
    assert not Farmer.objects.exists()


def test_manager_can_approve_on_creation(auth_client, village, make_user):
    client, manager = auth_client("FACTORY_MANAGER")
    # Factory managers approve but do not create; give this one creation rights for the test.
    from apps.accounts.models import Permission, UserPermissionOverride

    UserPermissionOverride.objects.create(
        user=manager, permission=Permission.objects.get(code="farmers.create"), effect="ALLOW"
    )
    manager.clear_permission_cache()
    r = client.post(BASE, staff_payload(village, approve_now=True), format="json")
    assert r.status_code == 201, r.content
    body = r.json()["data"]
    assert body["status"] == "APPROVED" and body["farmer_code"].startswith("SCF-")
    assert body["bank_account"]["is_verified"] is True
    assert body["has_portal_account"] is True


def test_validation_errors_use_flat_field_names(auth_client, village):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(BASE, staff_payload(village, ifsc="SBIN123", account_number="12", mobile="12345"), format="json")
    assert r.status_code == 400
    assert {"ifsc", "account_number", "mobile"} <= set(r.json()["error"]["fields"])


# ------------------------------------------------------------------ verify / approve
def test_verify_is_blocked_until_documents_and_bank_are_checked(auth_client, make_farmer):
    client, _ = auth_client("REGISTRATION_OFFICER")
    farmer = make_farmer()
    r = client.post(f"{BASE}{farmer.pk}/verify/", {}, format="json")
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"
    assert len(r.json()["error"]["fields"]["requirements"]) == 3


def test_full_review_and_approval_gives_portal_access(
    api, auth_client, ready_farmer, sms_outbox, django_capture_on_commit_callbacks
):
    farmer = ready_farmer()
    officer_client, _ = auth_client("REGISTRATION_OFFICER")
    manager_client, manager = auth_client("FACTORY_MANAGER")

    assert manager_client.post(f"{BASE}{farmer.pk}/approve/", {}, format="json").status_code == 409  # not verified yet
    r = officer_client.post(f"{BASE}{farmer.pk}/verify/", {"remarks": "Checked at office"}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["data"]["status"] == "VERIFIED"
    # Officers cannot approve.
    assert officer_client.post(f"{BASE}{farmer.pk}/approve/", {}, format="json").status_code == 403

    with django_capture_on_commit_callbacks(execute=True):  # the SMS is sent only after the commit
        r = manager_client.post(f"{BASE}{farmer.pk}/approve/", {}, format="json")
    assert r.status_code == 200, r.content
    body = r.json()["data"]
    assert body["status"] == "APPROVED" and body["farmer_code"].startswith("SCF-")
    assert body["decided_by_name"] == manager.full_name

    user = User.objects.get(farmer_profile__pk=farmer.pk)
    assert user.role.code == "FARMER" and user.username == farmer.mobile and not user.has_usable_password()
    assert any(body["farmer_code"] in m["message"] for m in sms_outbox if m["to"] == farmer.mobile)

    # The farmer can now sign in with an SMS code.
    api.post("/api/v1/auth/otp/request/", {"mobile": farmer.mobile}, format="json")
    r = api.post(
        "/api/v1/auth/otp/verify/",
        {"mobile": farmer.mobile, "code": sms_code(sms_outbox, farmer.mobile)},
        format="json",
    )
    assert r.status_code == 200, r.content

    history = [h["to_status"] for h in officer_client.get(f"{BASE}{farmer.pk}/history/").json()["data"]]
    assert history == ["APPROVED", "VERIFIED", "PENDING"]


def test_farmer_ids_are_sequential_and_unique(make_user, ready_farmer):
    officer, manager = make_user("REGISTRATION_OFFICER"), make_user("FACTORY_MANAGER")
    codes = []
    for name in ("Anand Kulkarni", "Bhaskar Gaikwad", "Chandrakant Sawant"):
        farmer = ready_farmer(full_name=name)
        lifecycle.verify(officer, farmer)
        codes.append(lifecycle.approve(manager, farmer).farmer_code)
    numbers = [int(c.split("-")[1]) for c in codes]
    assert numbers == sorted(numbers) and len(set(numbers)) == 3


def test_editing_a_verified_record_sends_it_back_for_review(auth_client, ready_farmer, make_user):
    farmer = ready_farmer()
    lifecycle.verify(make_user("REGISTRATION_OFFICER"), farmer)
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.patch(f"{BASE}{farmer.pk}/", {"address_line": "New house, Ward 9"}, format="json")
    assert r.status_code == 200
    assert r.json()["data"]["status"] == "PENDING"


def test_changing_bank_details_requires_verification_again(auth_client, ready_farmer, make_user):
    farmer = ready_farmer()
    lifecycle.verify(make_user("REGISTRATION_OFFICER"), farmer)
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.put(f"{BASE}{farmer.pk}/bank-account/", bank(), format="json")
    assert r.status_code == 200, r.content
    data = r.json()["data"]
    assert data["bank_account"]["is_verified"] is False and data["status"] == "PENDING"
    assert AuditLog.objects.filter(action=AuditAction.FARMER_BANK_UPDATED).exists()


def test_reject_needs_a_reason_and_frees_the_mobile(
    auth_client, make_farmer, village, sms_outbox, django_capture_on_commit_callbacks
):
    farmer = make_farmer()
    client, _ = auth_client("FACTORY_MANAGER")
    assert client.post(f"{BASE}{farmer.pk}/reject/", {"reason": ""}, format="json").status_code == 400
    with django_capture_on_commit_callbacks(execute=True):
        r = client.post(f"{BASE}{farmer.pk}/reject/", {"reason": "Not a cane grower in our area"}, format="json")
    assert r.status_code == 200 and r.json()["data"]["status"] == "REJECTED"
    assert any("Not a cane grower" in m["message"] for m in sms_outbox if m["to"] == farmer.mobile)
    farmer.refresh_from_db()
    assert farmer.active_mobile is None and farmer.bank_account.active_fingerprint is None
    # Rejected records cannot be edited or approved.
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert officer.patch(f"{BASE}{farmer.pk}/", {"address_line": "x y z"}, format="json").status_code == 409
    assert client.post(f"{BASE}{farmer.pk}/approve/", {}, format="json").status_code == 409


def test_suspend_blocks_sign_in_and_reactivate_restores_it(api, auth_client, make_farmer, sms_outbox):
    farmer = make_farmer(approve_now=True)
    farmer_client = type(api)(REMOTE_ADDR="10.0.0.5")
    farmer_client.post("/api/v1/auth/otp/request/", {"mobile": farmer.mobile}, format="json")
    r = farmer_client.post(
        "/api/v1/auth/otp/verify/",
        {"mobile": farmer.mobile, "code": sms_code(sms_outbox, farmer.mobile)},
        format="json",
    )
    farmer_client.credentials(HTTP_AUTHORIZATION=f"Bearer {r.json()['data']['access']}")
    assert farmer_client.get("/api/v1/farmer/me/").status_code == 200

    manager, _ = auth_client("FACTORY_MANAGER")
    assert manager.post(f"{BASE}{farmer.pk}/suspend/", {"reason": "short"}, format="json").status_code == 200
    assert farmer_client.get("/api/v1/farmer/me/").status_code == 401  # session ended immediately
    farmer.refresh_from_db()
    assert farmer.user.is_active is False

    assert manager.post(f"{BASE}{farmer.pk}/reactivate/", {}, format="json").status_code == 200
    farmer.refresh_from_db()
    assert farmer.status == FarmerStatus.APPROVED and farmer.user.is_active is True


def test_changing_mobile_moves_the_sign_in_number(auth_client, make_farmer):
    farmer = make_farmer(approve_now=True)
    client, _ = auth_client("REGISTRATION_OFFICER")
    new_mobile = next_mobile()
    r = client.patch(f"{BASE}{farmer.pk}/", {"mobile": new_mobile}, format="json")
    assert r.status_code == 200, r.content
    farmer.refresh_from_db()
    assert farmer.user.mobile == new_mobile and farmer.user.username == new_mobile
    assert farmer.is_mobile_verified is False


def test_bank_number_reveal_is_permission_checked_and_logged(auth_client, make_farmer):
    account = next_account()
    farmer = make_farmer(bank_data=bank(account_number=account))
    weighbridge, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    assert weighbridge.post(f"{BASE}{farmer.pk}/bank-account/reveal/").status_code == 403
    accountant, user = auth_client("ACCOUNTANT")
    r = accountant.post(f"{BASE}{farmer.pk}/bank-account/reveal/")
    assert r.status_code == 200 and r.json()["data"]["account_number"] == account
    log = AuditLog.objects.get(action=AuditAction.FARMER_BANK_REVEALED, actor=user)
    assert account not in str(log.changes)


def test_bank_number_is_encrypted_at_rest(make_farmer):
    account = next_account()
    farmer = make_farmer(bank_data=bank(account_number=account))
    stored = farmer.bank_account.account_number_encrypted
    assert account not in stored and len(stored) > 50


# ------------------------------------------------------------------ duplicates
def test_same_mobile_or_bank_account_is_blocked(auth_client, make_farmer, village):
    existing = make_farmer()
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(BASE, staff_payload(village, mobile=existing.mobile), format="json")
    assert r.status_code == 409 and "mobile" in r.json()["error"]["fields"]
    from apps.core import crypto

    account = crypto.decrypt(existing.bank_account.account_number_encrypted)
    r = client.post(BASE, staff_payload(village, account_number=account, ifsc="SBIN0009999"), format="json")
    assert r.status_code == 409 and "account_number" in r.json()["error"]["fields"]


def test_similar_person_is_flagged_and_must_be_reviewed(auth_client, ready_farmer, make_farmer, village):
    original = make_farmer(full_name="Ganesh Rao Patil")
    # Same person typed differently (surname first, honorific) in the same village.
    suspect = ready_farmer(full_name="Shri Patil Ganesh Rao")
    assert suspect.possible_duplicate_ids == [original.pk]
    assert suspect.needs_duplicate_review is True

    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.get(f"{BASE}{suspect.pk}/duplicates/")
    assert [m["id"] for m in r.json()["data"]["matches"]] == [original.pk]
    assert client.post(f"{BASE}{suspect.pk}/verify/", {}, format="json").status_code == 409

    assert client.post(f"{BASE}{suspect.pk}/duplicates/clear/", {"remark": "x"}, format="json").status_code == 400
    r = client.post(
        f"{BASE}{suspect.pk}/duplicates/clear/", {"remark": "Different person: cousin, checked Aadhaar"}, format="json"
    )
    assert r.status_code == 200 and r.json()["data"]["has_possible_duplicates"] is False
    assert client.post(f"{BASE}{suspect.pk}/verify/", {}, format="json").status_code == 200

    listing = client.get(f"{BASE}?needs_duplicate_review=true").json()["data"]
    assert suspect.pk not in [f["id"] for f in listing]


def test_new_match_after_review_needs_another_review(make_farmer, make_user):
    officer = make_user("REGISTRATION_OFFICER")
    first = make_farmer(full_name="Ramesh Kale")
    farmer = make_farmer(full_name="Ramesh Kale")
    lifecycle.clear_duplicates(officer, farmer, "Different people")
    make_farmer(full_name="Kale Ramesh")
    farmer.refresh_from_db()
    from apps.farmers.services.duplicates import refresh_possible_duplicates

    refresh_possible_duplicates(farmer)
    assert first.pk in farmer.possible_duplicate_ids and farmer.has_unreviewed_duplicates


def test_different_people_with_same_name_elsewhere_are_not_flagged(make_farmer, other_village, village):
    from apps.locations.models import District, Taluka, Village

    far = Village.objects.create(
        taluka=Taluka.objects.create(district=District.objects.get(name="Pune"), name="Baramati"), name="Pandare"
    )
    make_farmer(full_name="Suresh Mane", relative_name="Vithal Mane", village=village)
    other = make_farmer(full_name="Suresh Mane", relative_name="Baban Mane", village=far)
    assert other.possible_duplicate_ids == []


# ------------------------------------------------------------------ documents
def test_document_review_and_file_access(auth_client, make_farmer, make_user):
    farmer = make_farmer(uploads={"ID_PROOF": upload()})
    doc = farmer.documents.get()
    officer, _ = auth_client("REGISTRATION_OFFICER")
    assert (
        officer.post(f"{BASE}{farmer.pk}/documents/{doc.pk}/review/", {"status": "REJECTED"}, format="json").status_code
        == 400
    )
    r = officer.post(
        f"{BASE}{farmer.pk}/documents/{doc.pk}/review/",
        {"status": "REJECTED", "remarks": "Photo is blurred"},
        format="json",
    )
    assert r.status_code == 200 and r.json()["data"]["status"] == "REJECTED"

    r = officer.get(f"{BASE}{farmer.pk}/documents/{doc.pk}/file/")
    assert r.status_code == 200 and r["Content-Type"] == "image/jpeg"
    assert r["Cache-Control"] == "private, no-store" and "sandbox" in r["Content-Security-Policy"]
    assert AuditLog.objects.filter(action=AuditAction.FARMER_DOCUMENT_VIEWED).exists()

    # Weighbridge staff can look farmers up but not open their ID documents.
    weighbridge, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    assert weighbridge.get(f"{BASE}{farmer.pk}/").status_code == 200
    assert weighbridge.get(f"{BASE}{farmer.pk}/documents/{doc.pk}/file/").status_code == 403


def test_document_of_another_farmer_is_not_reachable_through_this_farmer(auth_client, make_farmer):
    a = make_farmer(uploads={"ID_PROOF": upload()})
    b = make_farmer()
    client, _ = auth_client("REGISTRATION_OFFICER")
    doc = a.documents.get()
    assert client.get(f"{BASE}{b.pk}/documents/{doc.pk}/file/").status_code == 404


def test_document_queue_lists_pending_documents(auth_client, make_farmer):
    make_farmer(uploads={"ID_PROOF": upload(), "PHOTO": upload("me.jpg")})
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.get("/api/v1/farmer-documents/")
    assert r.status_code == 200 and len(r.json()["data"]) == 2
    assert r.json()["data"][0]["farmer"]["application_ref"].startswith("APP-")
    accountant, _ = auth_client("ACCOUNTANT")
    assert accountant.get("/api/v1/farmer-documents/").status_code == 403


def test_rejecting_a_required_document_after_verification_reopens_review(ready_farmer, make_user):
    officer = make_user("REGISTRATION_OFFICER")
    farmer = ready_farmer()
    lifecycle.verify(officer, farmer)
    doc = farmer.documents.get(doc_type="ID_PROOF")
    documents.review(doc, officer, status="REJECTED", remarks="Expired document")
    farmer.refresh_from_db()
    assert farmer.status == FarmerStatus.PENDING


# ------------------------------------------------------------------ list, filters, stats
def test_list_search_filters_and_pagination(auth_client, make_farmer, other_village):
    for i in range(3):
        make_farmer(full_name=f"Anil Shinde {'abc'[i]}")
    target = make_farmer(full_name="Vasant Jadhav", village=other_village)
    client, _ = auth_client("WEIGHBRIDGE_OPERATOR")
    r = client.get(f"{BASE}?search=vasant")
    assert [f["id"] for f in r.json()["data"]] == [target.pk]
    assert client.get(f"{BASE}?search={target.application_ref}").json()["data"][0]["id"] == target.pk
    assert client.get(f"{BASE}?village={other_village.pk}").json()["meta"]["pagination"]["total"] == 1
    assert client.get(f"{BASE}?status=PENDING,VERIFIED&page_size=2").json()["meta"]["pagination"]["total"] == 4
    assert client.get(f"{BASE}?status=NOPE").json()["data"] == []
    assert client.get(f"{BASE}?district={other_village.taluka.district_id}").json()["meta"]["pagination"]["total"] == 4


def test_stats(auth_client, make_farmer):
    make_farmer(uploads={"ID_PROOF": upload()})
    make_farmer(approve_now=True)
    client, _ = auth_client("FACTORY_MANAGER")
    body = client.get(f"{BASE}stats/").json()["data"]
    assert body["by_status"]["PENDING"] == 1 and body["by_status"]["APPROVED"] == 1
    assert body["total"] == 2 and body["pending_documents"] == 1


def test_self_registered_application_is_marked(make_farmer):
    farmer = make_farmer(source=RegistrationSource.SELF)
    assert farmer.created_by is None and farmer.is_mobile_verified


def test_existing_farmer_account_without_record_is_linked_on_approval(make_user, make_farmer):
    """Farmer accounts made on the Users page (before farmer records existed) are reused, not duplicated."""
    account = make_user("FARMER", mobile=next_mobile())
    account.is_active = False
    account.save()
    farmer = make_farmer(mobile=account.mobile, approve_now=True)
    assert farmer.user_id == account.pk
    account.refresh_from_db()
    assert account.is_active and account.full_name == farmer.full_name
    assert User.objects.filter(mobile=account.mobile).count() == 1
