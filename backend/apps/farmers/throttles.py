from apps.accounts.throttles import _IPScopedThrottle


class RegistrationThrottle(_IPScopedThrottle):
    scope = "registration"
