"""Production settings. Every value here must be safe by default."""

from .base import *  # noqa: F403
from .base import env

DEBUG = False
LOG_FORMAT = "json"
LOGGING["handlers"]["console"]["formatter"] = "json"  # noqa: F405

SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=31536000)
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = env.bool("SECURE_HSTS_PRELOAD", default=False)
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
AUTH_COOKIE["SECURE"] = True  # noqa: F405

# API documentation is only available to authenticated staff in production.
SPECTACULAR_SETTINGS["SERVE_PERMISSIONS"] = ["apps.accounts.permissions.IsStaffUser"]  # noqa: F405
SPECTACULAR_SETTINGS["SERVE_AUTHENTICATION"] = [  # noqa: F405
    "apps.accounts.authentication.AppJWTAuthentication"
]
