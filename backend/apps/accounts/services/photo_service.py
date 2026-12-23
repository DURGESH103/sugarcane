"""Profile photos: every user may add, replace or remove their own."""

import io

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.services.documents import prepare_upload

from ..models import User

PHOTO_SIDE = 512
FIELD = "photo"


def _reject(message: str) -> ServiceError:
    return ServiceError(message, code="validation_error", fields={FIELD: [message]})


def _square_jpeg(content: bytes) -> bytes:
    """Centre-crop to a square and re-encode as JPEG (no EXIF or location data survives)."""
    with Image.open(io.BytesIO(content)) as image:
        image.load()
        if image.mode in ("RGBA", "LA", "P"):
            rgba = image.convert("RGBA")
            image = Image.new("RGB", rgba.size, (255, 255, 255))
            image.paste(rgba, mask=rgba.getchannel("A"))
        square = ImageOps.fit(image.convert("RGB"), (PHOTO_SIDE, PHOTO_SIDE), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        square.save(out, format="JPEG", quality=85, optimize=True)
        return out.getvalue()


def _delete_later(name: str) -> None:
    if name:
        storage = User._meta.get_field("photo").storage
        transaction.on_commit(lambda: storage.delete(name))


@transaction.atomic
def set_photo(user: User, uploaded) -> User:
    # Same checks as farmer documents: real type from the bytes, damaged images refused, size limit.
    content, content_type, _, _ = prepare_upload(uploaded, field=FIELD)
    if content_type not in ("image/jpeg", "image/png"):
        raise _reject("Choose a JPEG or PNG photo.")
    old = user.photo.name if user.photo else ""
    user.photo.save("photo.jpg", ContentFile(_square_jpeg(content)), save=False)
    user.photo_updated_at = timezone.now()
    new = user.photo.name
    try:
        user.save(update_fields=["photo", "photo_updated_at", "updated_at"])
    except Exception:
        user.photo.storage.delete(new)
        raise
    _delete_later(old)
    audit.record(
        AuditAction.PROFILE_UPDATED, actor=user, entity=user, changes={"photo": "replaced" if old else "added"}
    )
    return user


@transaction.atomic
def remove_photo(user: User) -> User:
    if not user.photo:
        return user
    old = user.photo.name
    user.photo = ""
    user.photo_updated_at = None
    user.save(update_fields=["photo", "photo_updated_at", "updated_at"])
    _delete_later(old)
    audit.record(AuditAction.PROFILE_UPDATED, actor=user, entity=user, changes={"photo": "removed"})
    return user
