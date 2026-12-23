import io

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.audit.models import AuditAction, AuditLog

pytestmark = pytest.mark.django_db
URL = "/api/v1/auth/me/photo/"


@pytest.fixture(autouse=True)
def _private_media(settings, tmp_path):
    settings.PRIVATE_MEDIA_ROOT = str(tmp_path)


def image(fmt="PNG", size=(800, 400), mode="RGBA", name=None, exif=None):
    buf = io.BytesIO()
    color = (20, 120, 60, 128) if mode == "RGBA" else (20, 120, 60)
    kwargs = {"exif": exif} if exif else {}
    Image.new(mode, size, color).save(buf, format=fmt, **kwargs)
    ext = "png" if fmt == "PNG" else "jpg"
    return SimpleUploadedFile(name or f"me.{ext}", buf.getvalue(), content_type=f"image/{ext}")


def served(response) -> Image.Image:
    return Image.open(io.BytesIO(b"".join(response.streaming_content)))


@pytest.mark.parametrize("role", ["FARMER", "REGISTRATION_OFFICER", "ACCOUNTS_MANAGER", "SUPER_ADMIN"])
def test_every_user_can_add_their_photo(auth_client, role):
    client, user = auth_client(role)
    r = client.put(URL, {"photo": image()}, format="multipart")
    assert r.status_code == 200, r.content
    assert r.json()["data"]["photo_updated_at"]
    assert client.get("/api/v1/auth/me/").json()["data"]["photo_updated_at"]

    got = client.get(URL)
    assert got.status_code == 200 and got["Content-Type"] == "image/jpeg"
    assert got["Cache-Control"].startswith("private")
    photo = served(got)
    assert photo.format == "JPEG" and photo.size == (512, 512)
    assert AuditLog.objects.filter(action=AuditAction.PROFILE_UPDATED, actor=user, changes={"photo": "added"}).exists()


def test_camera_and_location_data_are_removed(auth_client):
    client, _ = auth_client("FARMER")
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # camera make
    exif[0x8825] = {2: (18.0, 31.0, 0.0)}  # GPS block
    r = client.put(URL, {"photo": image("JPEG", (300, 600), "RGB", exif=exif.tobytes())}, format="multipart")
    assert r.status_code == 200, r.content
    photo = served(client.get(URL))
    assert photo.size == (512, 512)
    assert not photo.getexif()


def test_replacing_and_removing_delete_the_old_file(auth_client, django_capture_on_commit_callbacks):
    client, user = auth_client("FARMER")
    storage = user._meta.get_field("photo").storage
    with django_capture_on_commit_callbacks(execute=True):
        client.put(URL, {"photo": image()}, format="multipart")
    user.refresh_from_db()
    first = user.photo.name
    assert storage.exists(first)

    with django_capture_on_commit_callbacks(execute=True):
        assert client.put(URL, {"photo": image("JPEG", mode="RGB")}, format="multipart").status_code == 200
    user.refresh_from_db()
    assert user.photo.name != first and storage.exists(user.photo.name)
    assert not storage.exists(first)

    second = user.photo.name
    with django_capture_on_commit_callbacks(execute=True):
        r = client.delete(URL)
    assert r.status_code == 200 and r.json()["data"]["photo_updated_at"] is None
    assert not storage.exists(second)
    assert client.get(URL).status_code == 404
    assert AuditLog.objects.filter(action=AuditAction.PROFILE_UPDATED, changes={"photo": "removed"}).exists()
    # Removing again is harmless.
    assert client.delete(URL).status_code == 200


@pytest.mark.parametrize(
    "upload",
    [
        SimpleUploadedFile("me.png", b"<script>alert(1)</script>", content_type="image/png"),
        SimpleUploadedFile("me.pdf", b"%PDF-1.4\n%%EOF", content_type="application/pdf"),
        SimpleUploadedFile("me.png", b"", content_type="image/png"),
    ],
    ids=["not-an-image", "pdf", "empty"],
)
def test_only_real_jpeg_or_png_photos_are_accepted(auth_client, upload):
    client, user = auth_client("FARMER")
    r = client.put(URL, {"photo": upload}, format="multipart")
    assert r.status_code == 400
    assert "photo" in r.json()["error"]["fields"]
    user.refresh_from_db()
    assert not user.photo


def test_photo_larger_than_the_limit_is_refused(auth_client, settings):
    settings.FARMERS = {**settings.FARMERS, "DOCUMENT_MAX_BYTES": 1000}
    client, _ = auth_client("FARMER")
    r = client.put(URL, {"photo": image(size=(900, 900), mode="RGB", fmt="JPEG")}, format="multipart")
    assert r.status_code == 400 and "photo" in r.json()["error"]["fields"]


def test_photos_need_a_session():
    assert APIClient().get(URL).status_code == 401
    assert APIClient().put(URL, {"photo": image()}, format="multipart").status_code == 401


def test_user_administrators_can_see_other_users_photos(auth_client):
    farmer_client, farmer = auth_client("FARMER")
    farmer_client.put(URL, {"photo": image()}, format="multipart")
    other = f"/api/v1/users/{farmer.pk}/photo/"

    admin, _ = auth_client("SUPER_ADMIN")
    listed = admin.get("/api/v1/users/", {"search": farmer.username}).json()["data"]
    assert listed[0]["photo_updated_at"]
    assert admin.get(other).status_code == 200

    registrar, _ = auth_client("REGISTRATION_OFFICER")
    assert registrar.get(other).status_code == 403
    assert farmer_client.get(other).status_code == 403

    no_photo_client, no_photo = auth_client("FARMER")
    assert admin.get(f"/api/v1/users/{no_photo.pk}/photo/").status_code == 404
