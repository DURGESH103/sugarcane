"""The factory details printed on reports."""

from django.core.files.base import ContentFile
from django.db import transaction

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.farmers.services.documents import prepare_upload

from ..models import FactoryProfile

FIELDS = ("name", "address", "phone", "email", "gstin")
LOGO_TYPES = {"image/jpeg", "image/png"}


@transaction.atomic
def save(actor, data: dict, logo=None, remove_logo: bool = False) -> FactoryProfile:
    profile = FactoryProfile.objects.select_for_update().filter(pk=1).first() or FactoryProfile(pk=1)
    changes = {}
    for name in FIELDS:
        if name in data and getattr(profile, name) != data[name]:
            changes[name] = {"from": getattr(profile, name), "to": data[name]}
            setattr(profile, name, data[name])
    old_logo = profile.logo.name if profile.logo else ""
    if logo is not None:
        # Re-encoded by the same checks as farmer documents (type sniffing, image rebuilt, size limit).
        content, content_type, ext, _ = prepare_upload(logo, field="logo")
        if content_type not in LOGO_TYPES:
            raise ServiceError(
                "The logo must be a JPEG or PNG image.", code="validation_error", fields={"logo": ["JPEG or PNG only."]}
            )
        profile.logo.save(f"logo{ext}", ContentFile(content), save=False)
        profile.logo_content_type = content_type
        changes["logo"] = "replaced" if old_logo else "added"
    elif remove_logo and old_logo:
        profile.logo = ""
        profile.logo_content_type = ""
        changes["logo"] = "removed"
    profile.updated_by = actor
    profile.save()
    if old_logo and changes.get("logo") in ("replaced", "removed"):
        storage = FactoryProfile._meta.get_field("logo").storage
        transaction.on_commit(lambda: storage.delete(old_logo))
    if changes:
        audit.record(AuditAction.FACTORY_PROFILE_SAVED, actor=actor, entity=profile, changes=changes)
    return profile
