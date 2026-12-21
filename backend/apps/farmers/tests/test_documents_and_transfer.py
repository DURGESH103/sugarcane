import csv
import io

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from openpyxl import Workbook, load_workbook
from PIL import Image

from apps.accounts.models import User
from apps.audit.models import AuditAction, AuditLog
from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer, FarmerStatus, NumberSequence
from apps.farmers.services import documents
from apps.locations.models import Taluka, Village

from .conftest import jpeg_bytes, next_account, next_mobile, pdf_bytes, png_bytes, upload

pytestmark = pytest.mark.django_db
BASE = "/api/v1/farmers/"


# ------------------------------------------------------------------ document safety
def _gps_exif() -> bytes:
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # camera make
    exif[0x8825] = {1: "N", 2: (16.0, 42.0, 0.0), 3: "E", 4: (74.0, 14.0, 0.0)}  # GPS block
    return exif.tobytes()


def test_photo_location_and_metadata_are_removed(make_farmer):
    raw = jpeg_bytes(exif=_gps_exif())
    assert Image.open(io.BytesIO(raw)).getexif()  # the original carries EXIF
    farmer = make_farmer(uploads={"PHOTO": upload("me.jpg", raw)})
    doc = farmer.documents.get()
    with doc.file.open("rb") as fh:
        stored = Image.open(io.BytesIO(fh.read()))
        assert not stored.getexif()
    assert doc.content_type == "image/jpeg" and len(doc.sha256) == 64


def test_large_photos_are_scaled_down(make_farmer, settings):
    settings.FARMERS = {**settings.FARMERS, "DOCUMENT_MAX_IMAGE_SIDE": 100}
    farmer = make_farmer(uploads={"PHOTO": upload("big.jpg", jpeg_bytes(size=(400, 300)))})
    with farmer.documents.get().file.open("rb") as fh:
        assert max(Image.open(io.BytesIO(fh.read())).size) == 100


def test_png_stays_png(make_farmer):
    farmer = make_farmer(uploads={"BANK_PROOF": upload("cheque.png", png_bytes(), "image/png")})
    assert farmer.documents.get().content_type == "image/png"


@pytest.mark.parametrize(
    ("name", "content", "message"),
    [
        ("virus.jpg", b"MZ\x90\x00binary", "Only JPG, PNG or PDF"),
        ("fake.jpg", b"\xff\xd8\xff\xe0 not really a jpeg", "damaged"),
        ("script.pdf", pdf_bytes(b"/OpenAction << /S /JavaScript /JS (app.alert(1)) >>"), "scripts"),
        ("locked.pdf", pdf_bytes(b"/Encrypt 5 0 R"), "Password-protected"),
        ("empty.pdf", b"", "empty"),
    ],
)
def test_unsafe_or_invalid_files_are_refused(make_farmer, name, content, message):
    farmer = make_farmer()
    with pytest.raises(ServiceError) as exc:
        documents.store(farmer, "OTHER", SimpleUploadedFile(name, content))
    assert message in str(exc.value.detail)


def test_plain_pdf_is_accepted(make_farmer):
    farmer = make_farmer(uploads={"ID_PROOF": upload("id.pdf", pdf_bytes(), "application/pdf")})
    assert farmer.documents.get().content_type == "application/pdf"


def test_size_limit(make_farmer, settings):
    settings.FARMERS = {**settings.FARMERS, "DOCUMENT_MAX_BYTES": 1000}
    farmer = make_farmer()
    with pytest.raises(ServiceError, match="larger than"):
        documents.store(farmer, "OTHER", SimpleUploadedFile("big.pdf", pdf_bytes(b"x" * 2000)))


def test_staff_upload_endpoint(auth_client, make_farmer):
    farmer = make_farmer()
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(f"{BASE}{farmer.pk}/documents/", {"doc_type": "ID_PROOF", "file": upload()}, format="multipart")
    assert r.status_code == 201 and r.json()["data"]["doc_type"] == "ID_PROOF"
    viewer, _ = auth_client("ACCOUNTANT")
    r = viewer.post(f"{BASE}{farmer.pk}/documents/", {"doc_type": "ID_PROOF", "file": upload()}, format="multipart")
    assert r.status_code == 403


# ------------------------------------------------------------------ import
HEADER = [
    "farmer_code", "full_name", "relation", "relative_name", "mobile", "email", "date_of_birth", "gender",
    "address_line", "state", "district", "taluka", "village", "pincode", "account_holder_name",
    "account_number", "ifsc", "bank_name", "branch_name",
]  # fmt: skip


def row(place, **overrides):
    data = {
        "farmer_code": "",
        "full_name": "Imported Farmer",
        "relation": "father",
        "relative_name": "Old Farmer",
        "mobile": next_mobile(),
        "email": "",
        "date_of_birth": "15-06-1975",
        "gender": "male",
        "address_line": "Main road",
        "state": "Maharashtra",
        "district": place.taluka.district.name,
        "taluka": place.taluka.name,
        "village": place.name.upper(),  # names match case-insensitively
        "pincode": "416007",
        "account_holder_name": "Imported Farmer",
        "account_number": next_account(),
        "ifsc": "SBIN0001234",
        "bank_name": "SBI",
        "branch_name": "",
    }
    data.update(overrides)
    return data


def csv_file(rows, name="farmers.csv"):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=HEADER)
    writer.writeheader()
    writer.writerows(rows)
    return SimpleUploadedFile(name, out.getvalue().encode("utf-8-sig"), content_type="text/csv")


def xlsx_file(rows):
    wb = Workbook()
    ws = wb.active
    ws.append(HEADER)
    for r in rows:
        ws.append([r[h] for h in HEADER])
    buffer = io.BytesIO()
    wb.save(buffer)
    return SimpleUploadedFile("farmers.xlsx", buffer.getvalue())


def test_import_check_then_commit(auth_client, village):
    client, officer = auth_client("REGISTRATION_OFFICER")
    rows = [row(village, full_name=f"Imported Farmer {c}") for c in "ABC"]
    rows[1]["farmer_code"] = "SCF-000500"
    r = client.post(f"{BASE}import/", {"file": csv_file(rows), "commit": "false"}, format="multipart")
    assert r.status_code == 200, r.content
    report = r.json()["data"]
    assert report["valid_rows"] == 3 and report["errors"] == [] and report["committed"] is False
    assert not Farmer.objects.exists()

    r = client.post(f"{BASE}import/", {"file": csv_file(rows), "commit": "true"}, format="multipart")
    assert r.status_code == 201 and r.json()["data"]["imported"] == 3
    farmers = Farmer.objects.order_by("pk")
    assert {f.status for f in farmers} == {FarmerStatus.APPROVED}
    assert farmers[1].farmer_code == "SCF-000500"
    assert all(f.user_id for f in farmers) and User.objects.filter(role__code="FARMER").count() == 3
    # New IDs continue after the highest imported one.
    assert NumberSequence.objects.get(name="farmer-code").last_value >= 500
    assert AuditLog.objects.filter(action=AuditAction.FARMERS_IMPORTED, actor=officer).exists()


def test_import_with_any_error_imports_nothing(auth_client, village, make_farmer):
    existing = make_farmer()
    client, _ = auth_client("REGISTRATION_OFFICER")
    repeated = next_mobile()
    rows = [
        row(village),
        row(village, mobile=existing.mobile),
        row(village, village="Atlantis"),
        row(village, ifsc="BAD", date_of_birth="31/31/2020"),
        row(village, mobile=repeated),
        row(village, mobile=repeated),
    ]
    r = client.post(f"{BASE}import/", {"file": csv_file(rows), "commit": "true"}, format="multipart")
    assert r.status_code == 200
    report = r.json()["data"]
    assert report["committed"] is False and report["imported"] == 0
    problems = {(e["row"], e["field"]) for e in report["errors"]}
    assert (3, "mobile") in problems and (4, "village") in problems
    assert (5, "ifsc") in problems and (5, "date_of_birth") in problems and (7, "mobile") in problems
    assert Farmer.objects.count() == 1


def test_import_excel_file(auth_client, village):
    client, _ = auth_client("SUPER_ADMIN")
    r = client.post(f"{BASE}import/", {"file": xlsx_file([row(village)]), "commit": "true"}, format="multipart")
    assert r.status_code == 201, r.content


def test_import_rejects_wrong_files(auth_client):
    client, _ = auth_client("REGISTRATION_OFFICER")
    bad = SimpleUploadedFile("farmers.pdf", pdf_bytes())
    assert client.post(f"{BASE}import/", {"file": bad}, format="multipart").status_code == 400
    missing = SimpleUploadedFile("f.csv", b"full_name,mobile\nA,9876543210\n")
    r = client.post(f"{BASE}import/", {"file": missing}, format="multipart")
    assert r.status_code == 400 and "Missing columns" in r.json()["error"]["message"]


def test_import_row_limit(auth_client, village, settings):
    settings.FARMERS = {**settings.FARMERS, "IMPORT_MAX_ROWS": 2}
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.post(f"{BASE}import/", {"file": csv_file([row(village) for _ in range(3)])}, format="multipart")
    assert r.status_code == 400 and "at most 2" in r.json()["error"]["message"]


def test_import_templates(auth_client):
    client, _ = auth_client("REGISTRATION_OFFICER")
    r = client.get(f"{BASE}import/template/?file_format=xlsx")
    assert r.status_code == 200 and "attachment" in r["Content-Disposition"]
    sheet = load_workbook(io.BytesIO(r.content)).active
    assert [c.value for c in sheet[1]] == HEADER
    r = client.get(f"{BASE}import/template/")
    assert r.content.decode("utf-8-sig").splitlines()[0] == ",".join(HEADER)


# ------------------------------------------------------------------ export
def test_export_masks_bank_numbers_and_neutralises_formulas(auth_client, make_farmer):
    farmer = make_farmer(full_name="Raju Patil", address_line='=HYPERLINK("http://evil")')
    client, user = auth_client("ACCOUNTS_MANAGER")
    r = client.get(f"{BASE}export/?status=PENDING")
    assert r.status_code == 200 and r["Content-Disposition"].startswith('attachment; filename="farmers-')
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][:4] == ["Farmer ID", "Application", "Status", "Full name"]
    record = dict(zip(rows[0], rows[1], strict=True))
    assert record["Account number"] == f"XXXXXX{farmer.bank_account.account_last4}"
    assert record["Address"].startswith("'=")
    assert AuditLog.objects.filter(action=AuditAction.FARMERS_EXPORTED, actor=user).exists()

    r = client.get(f"{BASE}export/?file_format=xlsx&status=APPROVED")
    sheet = load_workbook(io.BytesIO(r.content)).active
    assert sheet.max_row == 1  # header only: the filter applies


# ------------------------------------------------------------------ locations import command
def test_import_locations_command(tmp_path, db):
    path = tmp_path / "villages.csv"
    path.write_text(
        "state,district,taluka,village,pincode\n"
        "Maharashtra,Satara,Karad,Malkapur,415539\n"
        "Maharashtra,Satara,Karad,Malkapur,415539\n"
        ",Satara,Karad,Kale,\n",
        encoding="utf-8",
    )
    call_command("import_locations", str(path))
    taluka = Taluka.objects.get(name="Karad")
    assert sorted(Village.objects.filter(taluka=taluka).values_list("name", flat=True)) == ["Kale", "Malkapur"]
    call_command("import_locations", str(path))  # safe to repeat
    assert Village.objects.filter(taluka=taluka).count() == 2

    bad = tmp_path / "bad.csv"
    bad.write_text("district,taluka,village,pincode\nNowhere,X,Y,\nSatara,Karad,Z,12\n", encoding="utf-8")
    with pytest.raises(CommandError, match="Nothing was imported"):
        call_command("import_locations", str(bad))
    assert not Village.objects.filter(name="Z").exists()
