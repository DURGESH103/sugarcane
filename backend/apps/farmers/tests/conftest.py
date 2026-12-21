import io
import itertools
import re

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.farmers.models import RegistrationSource
from apps.farmers.services import lifecycle
from apps.locations.models import District, Taluka, Village

_mobiles = itertools.count(1)
_accounts = itertools.count(1)


def jpeg_bytes(size=(64, 48), color=(120, 160, 90), exif: bytes | None = None) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, format="JPEG", exif=exif or b"")
    return out.getvalue()


def png_bytes(size=(40, 40)) -> bytes:
    out = io.BytesIO()
    Image.new("RGBA", size, (10, 120, 60, 255)).save(out, format="PNG")
    return out.getvalue()


def pdf_bytes(extra: bytes = b"") -> bytes:
    return b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n" + extra + b"\ntrailer << >>\n%%EOF\n"


def upload(name="id.jpg", content=None, content_type="image/jpeg"):
    return SimpleUploadedFile(name, content if content is not None else jpeg_bytes(), content_type=content_type)


def next_mobile() -> str:
    return f"91{next(_mobiles):08d}"


def next_account() -> str:
    return f"5{next(_accounts):011d}"


@pytest.fixture
def village(db):
    district = District.objects.get(state__code="MH", name="Kolhapur")
    taluka = Taluka.objects.create(district=district, name="Karveer")
    return Village.objects.create(taluka=taluka, name="Kalamba", pincode="416007")


@pytest.fixture
def other_village(village):
    return Village.objects.create(taluka=village.taluka, name="Uchgaon", pincode="416005")


def personal(village, **overrides):
    data = {
        "full_name": "Ganesh Rao Patil",
        "relation_type": "FATHER",
        "relative_name": "Rao Patil",
        "email": "",
        "date_of_birth": None,
        "gender": "MALE",
        "address_line": "House 12, Main Road",
        "village": village,
        "pincode": "416007",
        "mobile": next_mobile(),
    }
    data.update(overrides)
    return data


def bank(**overrides):
    data = {
        "account_holder_name": "Ganesh Rao Patil",
        "account_number": next_account(),
        "ifsc": "SBIN0001234",
        "bank_name": "State Bank of India",
        "branch_name": "Kolhapur",
    }
    data.update(overrides)
    return data


@pytest.fixture
def make_farmer(village, make_user):
    """Create a registration through the real service layer."""

    def _make(
        *, actor=None, source=RegistrationSource.STAFF, uploads=None, approve_now=False, bank_data=None, **fields
    ):
        if actor is None and (source != RegistrationSource.SELF or approve_now):
            actor = make_user("SUPER_ADMIN")
        return lifecycle.create_farmer(
            actor,
            personal(fields.pop("village", village), **fields),
            bank_data or bank(),
            source=source,
            uploads=uploads,
            approve_now=approve_now,
            is_mobile_verified=source == RegistrationSource.SELF,
        )

    return _make


@pytest.fixture
def ready_farmer(make_farmer, make_user):
    """A PENDING registration whose documents and bank details are verified (ready to verify)."""

    def _ready(**fields):
        officer = make_user("REGISTRATION_OFFICER")
        farmer = make_farmer(
            uploads={"ID_PROOF": upload(), "BANK_PROOF": upload("bank.png", png_bytes(), "image/png")}, **fields
        )
        from apps.farmers.services import documents

        for doc in farmer.documents.all():
            documents.review(doc, officer, status="VERIFIED")
        lifecycle.verify_bank_account(officer, farmer)
        farmer.refresh_from_db()
        return farmer

    return _ready


def sms_code(outbox, mobile: str) -> str:
    message = [m for m in outbox if m["to"] == mobile][-1]["message"]
    return re.search(r"\b(\d{6})\b", message).group(1)
