"""
Base settings shared by every environment.

All secrets and environment-specific values are read from environment variables
(or a local, git-ignored ``backend/.env`` file). Nothing sensitive is hard-coded.
"""

from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
_env_file = BASE_DIR / ".env"
if _env_file.exists():
    environ.Env.read_env(str(_env_file))

# --------------------------------------------------------------------------- core
SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])

APP_NAME = "SugarCane Connect"
FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:5173")
# Printed on delivery receipts. Left blank, receipts show only the application name.
FACTORY_NAME = env("FACTORY_NAME", default="")
# A farmer can reopen a resolved complaint for this many days; after that it closes.
COMPLAINT_REOPEN_DAYS = env.int("COMPLAINT_REOPEN_DAYS", default=15)

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    # third party
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "django_filters",
    "drf_spectacular",
    "drf_spectacular_sidecar",
    "corsheaders",
    # project apps
    "apps.core",
    "apps.accounts",
    "apps.audit",
    "apps.notifications",
    "apps.locations",
    "apps.farmers",
    "apps.seasons",
    "apps.land",
    "apps.procurement",
    "apps.weighbridge",
    "apps.finance",
    "apps.support",
    "apps.reports",
]

MIDDLEWARE = [
    "apps.core.middleware.RequestContextMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},
    }
]

# ----------------------------------------------------------------------- database
# DB_ENGINE=mysql (default, required for dev/prod) or sqlite (only for quick local iteration).
DB_ENGINE = env("DB_ENGINE", default="mysql")
if DB_ENGINE == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / env("SQLITE_NAME", default="local.sqlite3"),
            # Several writers at once (e.g. the weighbridge agent and a user): take the write lock at
            # the start of a transaction and wait for it instead of failing with "database is locked".
            "OPTIONS": {"transaction_mode": "IMMEDIATE", "timeout": 20},
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.mysql",
            "NAME": env("DB_NAME", default="sugarcane_connect"),
            "USER": env("DB_USER"),
            "PASSWORD": env("DB_PASSWORD"),
            "HOST": env("DB_HOST", default="127.0.0.1"),
            "PORT": env("DB_PORT", default="3306"),
            "CONN_MAX_AGE": env.int("DB_CONN_MAX_AGE", default=60),
            "CONN_HEALTH_CHECKS": True,
            "OPTIONS": {
                "charset": "utf8mb4",
                "init_command": "SET sql_mode='STRICT_TRANS_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO'",
                "isolation_level": "read committed",
            },
            "TEST": {
                "NAME": env("DB_TEST_NAME", default="test_sugarcane_connect"),
                "CHARSET": "utf8mb4",
                "COLLATION": "utf8mb4_0900_ai_ci",
            },
        }
    }

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_USER_MODEL = "accounts.User"

# -------------------------------------------------------------------------- cache
REDIS_URL = env("REDIS_URL", default="redis://127.0.0.1:6379/0")
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
        "KEY_PREFIX": env("CACHE_KEY_PREFIX", default="sc"),
        "TIMEOUT": 300,
        # protocol=2 keeps compatibility with older Redis servers (e.g. Windows ports).
        "OPTIONS": {"protocol": 2, "socket_connect_timeout": 2, "socket_timeout": 2},
    }
}

# ------------------------------------------------------------------- passwords
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
    {"NAME": "apps.accounts.validators.LetterAndDigitValidator"},
]

# ------------------------------------------------------------ i18n / time
LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / env("MEDIA_DIR", default="media")
DATA_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
# Uploaded personal documents live outside MEDIA_ROOT and are only served through
# permission-checked API views, never by the web server directly.
PRIVATE_MEDIA_ROOT = BASE_DIR / env("PRIVATE_MEDIA_DIR", default="private-media")

# Fernet keys for field-level encryption (newest first). Required outside DEBUG.
FIELD_ENCRYPTION_KEYS = env.list("FIELD_ENCRYPTION_KEYS", default=[])
# Keys one-way fingerprints (duplicate detection of encrypted values). Never change once data exists.
FIELD_HASH_KEY = env("FIELD_HASH_KEY", default="")

FARMERS = {
    "DOCUMENT_MAX_BYTES": env.int("FARMER_DOCUMENT_MAX_BYTES", default=5 * 1024 * 1024),
    "DOCUMENT_MAX_IMAGE_SIDE": 2400,
    "REGISTRATION_TOKEN_TTL_SECONDS": env.int("REGISTRATION_TOKEN_TTL_SECONDS", default=60 * 60),
    "IMPORT_MAX_ROWS": env.int("FARMER_IMPORT_MAX_ROWS", default=2000),
}

# --------------------------------------------------------------------- DRF
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.AppJWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["apps.core.renderers.EnvelopeJSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_RATES": {
        "auth_login": env("THROTTLE_LOGIN", default="10/min"),
        "auth_otp": env("THROTTLE_OTP", default="10/hour"),
        "auth_password": env("THROTTLE_PASSWORD", default="10/hour"),
        "auth_refresh": env("THROTTLE_REFRESH", default="60/min"),
        "registration": env("THROTTLE_REGISTRATION", default="30/hour"),
        # The weighbridge agent sends readings about once a second per device.
        "device_agent": env("THROTTLE_DEVICE_AGENT", default="600/min"),
    },
    "NUM_PROXIES": env.int("NUM_PROXIES", default=0),
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}

# --------------------------------------------------------------------- JWT
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_MINUTES", default=10)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_DAYS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": False,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": env("JWT_SIGNING_KEY", default=SECRET_KEY),
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}

# Refresh token is delivered only as an HttpOnly cookie, never in a JSON body.
AUTH_COOKIE = {
    "REFRESH_NAME": "sc_refresh",
    "CSRF_NAME": "sc_csrf",
    "PATH": "/api/v1/auth/",
    "SECURE": env.bool("AUTH_COOKIE_SECURE", default=True),
    "SAMESITE": "Strict",
    "DOMAIN": env("AUTH_COOKIE_DOMAIN", default=None),
}

# ------------------------------------------------------------- auth policy
AUTH_POLICY = {
    "MAX_FAILED_LOGINS": env.int("AUTH_MAX_FAILED_LOGINS", default=5),
    "LOCKOUT_MINUTES": env.int("AUTH_LOCKOUT_MINUTES", default=15),
}

OTP = {
    "LENGTH": 6,
    "TTL_SECONDS": env.int("OTP_TTL_SECONDS", default=300),
    "MAX_ATTEMPTS": env.int("OTP_MAX_ATTEMPTS", default=3),
    "RESEND_COOLDOWN_SECONDS": env.int("OTP_RESEND_COOLDOWN_SECONDS", default=60),
    "MAX_PER_HOUR": env.int("OTP_MAX_PER_HOUR", default=5),
}

# ---------------------------------------------------------- notifications
SMS_BACKEND = env("SMS_BACKEND", default="apps.notifications.sms.ConsoleSMSBackend")
# Used only by FileSMSBackend (development and end-to-end tests).
SMS_FILE_PATH = env("SMS_FILE_PATH", default=str(BASE_DIR / "sms-outbox.jsonl"))
# MSG91 (SMS_BACKEND=apps.notifications.sms.MSG91SMSBackend). Indian operators deliver only
# DLT-registered templates: MSG91_TEMPLATES maps a message purpose (OTP purposes such as
# LOGIN, and notification events such as PAYMENT_PAID) to its MSG91 template id, e.g.
# MSG91_TEMPLATES=LOGIN=65f0...,PAYMENT_PAID=65f1...
MSG91_AUTH_KEY = env("MSG91_AUTH_KEY", default="")
MSG91_SENDER_ID = env("MSG91_SENDER_ID", default="")
MSG91_TEMPLATES = env.dict("MSG91_TEMPLATES", default={})
# Background SMS/email for events: tries per message before it is marked failed.
NOTIFICATION_MAX_ATTEMPTS = env.int("NOTIFICATION_MAX_ATTEMPTS", default=3)
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = env("EMAIL_HOST", default="localhost")
EMAIL_PORT = env.int("EMAIL_PORT", default=25)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=False)
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="SugarCane Connect <no-reply@localhost>")

# ------------------------------------------------------------------ CORS
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=["http://localhost:5173"])
CORS_ALLOW_CREDENTIALS = True
CORS_URLS_REGEX = r"^/api/.*$"
CORS_ALLOW_HEADERS = ["accept", "authorization", "content-type", "x-csrf-token", "x-request-id"]
CORS_EXPOSE_HEADERS = ["x-request-id"]
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=["http://localhost:5173"])

# ------------------------------------------------------------- security
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# ---------------------------------------------------------------- celery
CELERY_BROKER_URL = env("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default=REDIS_URL)
CELERY_TASK_ALWAYS_EAGER = env.bool("CELERY_TASK_ALWAYS_EAGER", default=False)
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TIMEZONE = TIME_ZONE
CELERY_TASK_TIME_LIMIT = 300

# --------------------------------------------------------- OpenAPI docs
SPECTACULAR_SETTINGS = {
    "TITLE": "SugarCane Connect API",
    "DESCRIPTION": (
        "REST API for SugarCane Connect - farmer, procurement, weighbridge and payment "
        "management for a sugar factory. Authenticate with `POST /api/v1/auth/login`, then "
        "send the returned access token as `Authorization: Bearer <token>`."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v[0-9]",
    "COMPONENT_SPLIT_REQUEST": True,
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "REDOC_DIST": "SIDECAR",
    "SWAGGER_UI_SETTINGS": {"persistAuthorization": False, "displayRequestDuration": True},
    "SERVE_PERMISSIONS": ["rest_framework.permissions.AllowAny"],
    "ENUM_NAME_OVERRIDES": {
        "FarmerStatusEnum": "apps.farmers.models.FarmerStatus.choices",
        "DocumentStatusEnum": "apps.farmers.models.DocumentStatus.choices",
        "SeasonStatusEnum": "apps.seasons.models.SeasonStatus.choices",
        "CropStatusEnum": "apps.land.models.CropStatus.choices",
        "DeliveryStatusEnum": "apps.procurement.models.DeliveryStatus.choices",
        "WeighmentStatusEnum": "apps.procurement.models.WeighmentStatus.choices",
        "WeighmentRecordStatusEnum": "apps.weighbridge.models.WeighmentStatus.choices",
        "CorrectionStatusEnum": "apps.weighbridge.models.CorrectionStatus.choices",
        "RateStatusEnum": "apps.finance.models.RateStatus.choices",
        "EntryStatusEnum": "apps.finance.models.EntryStatus.choices",
        "PaymentStatusEnum": "apps.finance.models.PaymentStatus.choices",
    },
}

# ---------------------------------------------------------------- logging
LOG_LEVEL = env("LOG_LEVEL", default="INFO")
LOG_FORMAT = env("LOG_FORMAT", default="text")  # "json" in production
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"request_context": {"()": "apps.core.logging.RequestContextFilter"}},
    "formatters": {
        "text": {
            "format": "%(asctime)s %(levelname)-7s [%(request_id)s] %(name)s: %(message)s",
        },
        "json": {
            "()": "pythonjsonlogger.json.JsonFormatter",
            "format": "%(asctime)s %(levelname)s %(name)s %(message)s %(request_id)s %(user_id)s %(client_ip)s",
            "rename_fields": {"asctime": "timestamp", "levelname": "level", "name": "logger"},
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": LOG_FORMAT,
            "filters": ["request_context"],
        }
    },
    "root": {"handlers": ["console"], "level": LOG_LEVEL},
    "loggers": {
        "django": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "django.request": {"handlers": ["console"], "level": "ERROR", "propagate": False},
        "sugarcane": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
    },
}
