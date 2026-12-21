from rest_framework.throttling import SimpleRateThrottle


class _IPScopedThrottle(SimpleRateThrottle):
    """Throttles by client IP regardless of authentication."""

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginThrottle(_IPScopedThrottle):
    scope = "auth_login"


class OTPThrottle(_IPScopedThrottle):
    scope = "auth_otp"


class PasswordThrottle(_IPScopedThrottle):
    scope = "auth_password"


class RefreshThrottle(_IPScopedThrottle):
    scope = "auth_refresh"
