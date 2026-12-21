from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed

from apps.core.context import get_context

# Endpoints a user may reach while a password change is pending.
PASSWORD_CHANGE_ALLOWED_VIEWS = {"v1:auth-me", "v1:auth-password-change", "v1:auth-logout"}


class PasswordChangeRequired(PermissionDenied):
    default_detail = "You must change your password before continuing."
    default_code = "password_change_required"


class AppJWTAuthentication(JWTAuthentication):
    """JWT authentication that also enforces token revocation and forced password change."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if validated_token.get("tv") != user.token_version:
            raise AuthenticationFailed("Your session has ended. Please sign in again.", code="session_revoked")
        return user

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user, token = result
        get_context().user_id = user.pk
        if user.must_change_password:
            match = getattr(request._request, "resolver_match", None)
            if not match or match.view_name not in PASSWORD_CHANGE_ALLOWED_VIEWS:
                raise PasswordChangeRequired()
        return user, token
