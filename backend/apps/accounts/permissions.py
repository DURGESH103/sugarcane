from rest_framework.permissions import BasePermission

from .constants import Portal


class HasPermission(BasePermission):
    """Grants access when the authenticated user holds the given permission code(s).

    Usage: ``permission_classes = [HasPermission.require("users.view")]``
    """

    required: tuple[str, ...] = ()
    message = "You do not have permission to perform this action."

    @classmethod
    def require(cls, *codes: str):
        return type(f"HasPermission[{','.join(codes)}]", (cls,), {"required": codes})

    def has_permission(self, request, view) -> bool:
        user = request.user
        if not (user and user.is_authenticated and user.is_active):
            return False
        return all(user.has_app_permission(code) for code in self.required)


class IsStaffUser(BasePermission):
    """Any active factory staff member (not a farmer)."""

    message = "This area is available to factory staff only."

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_staff_member)


class IsFarmer(BasePermission):
    message = "This area is available to registered farmers only."

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.role.portal == Portal.FARMER)
