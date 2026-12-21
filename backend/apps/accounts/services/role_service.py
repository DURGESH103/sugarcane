from django.db import transaction

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import Permission, Role, RolePermission, User


@transaction.atomic
def set_role_permissions(actor: User, role: Role, codes: list[str]) -> Role:
    if role.is_super_admin:
        raise ServiceError("The Super Admin role always has every permission.", code="super_admin_role")
    if role.portal == "FARMER" and codes:
        raise ServiceError("Farmer accounts cannot be given staff permissions.", code="farmer_role_permissions")
    wanted = set(codes)
    perms = {p.code: p for p in Permission.objects.filter(code__in=wanted)}
    unknown = sorted(wanted - set(perms))
    if unknown:
        raise ServiceError(f"Unknown permission(s): {', '.join(unknown)}", code="validation_error")

    current = set(RolePermission.objects.filter(role=role).values_list("permission__code", flat=True))
    added, removed = sorted(wanted - current), sorted(current - wanted)
    if removed:
        RolePermission.objects.filter(role=role, permission__code__in=removed).delete()
    RolePermission.objects.bulk_create(
        [RolePermission(role=role, permission=perms[c], granted_by=actor) for c in added]
    )
    if added or removed:
        audit.record(
            AuditAction.ROLE_PERMISSIONS_UPDATED, actor=actor, entity=role, changes={"added": added, "removed": removed}
        )
    return role
