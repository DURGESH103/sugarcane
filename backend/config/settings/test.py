"""Settings for the automated test suite (pytest)."""

import tempfile

from cryptography.fernet import Fernet

from .base import *  # noqa: F403

DEBUG = False
# Fast hashing keeps the suite quick; production uses Argon2 (see base.py).
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "tests"}}
SMS_BACKEND = "apps.notifications.sms.LocMemSMSBackend"
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
CELERY_TASK_ALWAYS_EAGER = True
AUTH_COOKIE["SECURE"] = True  # noqa: F405
LOGGING["root"]["level"] = "WARNING"  # noqa: F405
LOGGING["loggers"]["sugarcane"]["level"] = "WARNING"  # noqa: F405
# Throttle rates are raised so functional tests are not rate-limited; throttle
# behaviour itself is covered by dedicated tests that override these settings.
REST_FRAMEWORK = {  # noqa: F405
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_THROTTLE_RATES": {
        "auth_login": "1000/min",
        "auth_otp": "1000/min",
        "auth_password": "1000/min",
        "auth_refresh": "1000/min",
        "registration": "1000/min",
        "device_agent": "10000/min",
    },
}

# Throwaway key and upload folder for each test session.
FIELD_ENCRYPTION_KEYS = [Fernet.generate_key().decode()]
FIELD_HASH_KEY = Fernet.generate_key().decode()
PRIVATE_MEDIA_ROOT = Path(tempfile.mkdtemp(prefix="sc-test-media-"))  # noqa: F405
