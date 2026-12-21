"""Farmer document uploads: validation, sanitising, storage and review."""

import hashlib
import io
import logging
from contextvars import ContextVar
from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import DocumentStatus, DocumentType, Farmer, FarmerDocument, FarmerStatus
from . import history

logger = logging.getLogger("sugarcane.farmers")

Image.MAX_IMAGE_PIXELS = 40_000_000  # refuse decompression bombs
_PDF_ACTIVE_CONTENT = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/RichMedia", b"/XFA")
ALLOWED_TYPES_TEXT = "JPG, PNG or PDF"


def _reject(field: str, message: str) -> ServiceError:
    return ServiceError(message, code="invalid_document", fields={field: [message]})


def _sniff(head: bytes) -> str | None:
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    return None


def _sanitise_image(raw: bytes, content_type: str, field: str) -> tuple[bytes, str, str]:
    """Re-encode the image: drops EXIF (including GPS location), applies rotation and limits size."""
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            probe.verify()
        image = Image.open(io.BytesIO(raw))
        image = ImageOps.exif_transpose(image)
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise _reject(field, "The image is damaged or not a real photo.") from exc
    max_side = settings.FARMERS["DOCUMENT_MAX_IMAGE_SIDE"]
    if max(image.size) > max_side:
        image.thumbnail((max_side, max_side))
    out = io.BytesIO()
    if content_type == "image/png" and image.mode in ("RGBA", "LA", "P", "1", "L"):
        image.save(out, format="PNG", optimize=True)
        return out.getvalue(), "image/png", ".png"
    image.convert("RGB").save(out, format="JPEG", quality=85, optimize=True)
    return out.getvalue(), "image/jpeg", ".jpg"


def _check_pdf(raw: bytes, field: str) -> None:
    if any(marker in raw for marker in _PDF_ACTIVE_CONTENT):
        raise _reject(field, "PDFs with scripts or embedded files are not accepted. Please upload a scan or photo.")
    if b"/Encrypt" in raw:
        raise _reject(field, "Password-protected PDFs cannot be checked. Please upload an unprotected copy.")


def prepare_upload(uploaded, *, field: str = "file") -> tuple[bytes, str, str, str]:
    """Validate an uploaded file. Returns (content, content_type, extension, original_name)."""
    if uploaded is None:
        raise _reject(field, "Choose a file to upload.")
    limit = settings.FARMERS["DOCUMENT_MAX_BYTES"]
    if uploaded.size > limit:
        raise _reject(field, f"The file is larger than {limit // (1024 * 1024)} MB.")
    raw = uploaded.read()
    if not raw:
        raise _reject(field, "The file is empty.")
    content_type = _sniff(raw[:16])
    if content_type is None:
        raise _reject(field, f"Only {ALLOWED_TYPES_TEXT} files are accepted.")
    if content_type == "application/pdf":
        _check_pdf(raw, field)
        ext = ".pdf"
    else:
        raw, content_type, ext = _sanitise_image(raw, content_type, field)
    original = Path(getattr(uploaded, "name", "") or "document").name[:200]
    return raw, content_type, ext, original


def store(farmer: Farmer, doc_type: str, uploaded, *, actor=None, field: str = "file") -> FarmerDocument:
    if doc_type not in DocumentType.values:
        raise _reject("doc_type", "Choose a valid document type.")
    content, content_type, ext, original = prepare_upload(uploaded, field=field)
    doc = FarmerDocument(
        farmer=farmer,
        doc_type=doc_type,
        original_name=original,
        content_type=content_type,
        size=len(content),
        sha256=hashlib.sha256(content).hexdigest(),
        uploaded_by=actor if getattr(actor, "pk", None) else None,
    )
    doc.file.save(f"upload{ext}", ContentFile(content), save=False)
    try:
        doc.save()
    except Exception:
        doc.file.delete(save=False)
        raise
    _track(doc)
    audit.record(
        AuditAction.FARMER_DOCUMENT_UPLOADED,
        actor=actor,
        entity=farmer,
        changes={"document": doc.pk, "type": doc_type, "size": doc.size, "content_type": content_type},
    )
    return doc


_tracker: ContextVar["StoredFiles | None"] = ContextVar("farmer_document_tracker", default=None)


class StoredFiles:
    """Deletes files written during a block if the block fails (database rollbacks don't remove files).

    with documents.StoredFiles():
        with transaction.atomic():
            documents.store(...)
    """

    def __init__(self):
        self.names: list[tuple] = []
        self._token = None

    def __enter__(self):
        self._token = _tracker.set(self)
        return self

    def __exit__(self, exc_type, exc, tb):
        _tracker.reset(self._token)
        if exc_type is not None:
            for storage, name in self.names:
                try:
                    storage.delete(name)
                except OSError:
                    logger.warning("Could not remove orphaned upload %s", name)
        return False


def _track(doc: FarmerDocument) -> None:
    tracker = _tracker.get()
    if tracker is not None:
        tracker.names.append((doc.file.storage, doc.file.name))


@transaction.atomic
def review(doc: FarmerDocument, actor, *, status: str, remarks: str = "") -> FarmerDocument:
    if status not in (DocumentStatus.VERIFIED, DocumentStatus.REJECTED):
        raise _reject("status", "Choose verified or rejected.")
    remarks = (remarks or "").strip()
    if status == DocumentStatus.REJECTED and len(remarks) < 5:
        raise _reject("remarks", "Explain why the document is rejected so the farmer can fix it.")
    doc = FarmerDocument.objects.select_for_update().get(pk=doc.pk)
    doc.status = status
    doc.remarks = remarks
    doc.reviewed_by = actor
    doc.reviewed_at = timezone.now()
    doc.save(update_fields=["status", "remarks", "reviewed_by", "reviewed_at", "updated_at"])
    farmer = Farmer.objects.select_for_update().get(pk=doc.farmer_id)
    if status == DocumentStatus.REJECTED and farmer.status == FarmerStatus.VERIFIED:
        history.change_status(farmer, FarmerStatus.PENDING, actor, "A document was rejected after verification.")
    audit.record(
        AuditAction.FARMER_DOCUMENT_REVIEWED,
        actor=actor,
        entity=farmer,
        changes={"document": doc.pk, "type": doc.doc_type, "status": status, "remarks": remarks},
    )
    return doc


def log_view(doc: FarmerDocument, actor) -> None:
    audit.record(
        AuditAction.FARMER_DOCUMENT_VIEWED,
        actor=actor,
        entity_type="farmers.Farmer",
        entity_id=str(doc.farmer_id),
        entity_label=str(doc.farmer),
        changes={"document": doc.pk, "type": doc.doc_type},
    )
