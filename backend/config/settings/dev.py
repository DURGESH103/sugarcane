"""Local development settings."""

from .base import *  # noqa: F403
from .base import env

DEBUG = env.bool("DJANGO_DEBUG", default=True)
AUTH_COOKIE["SECURE"] = env.bool("AUTH_COOKIE_SECURE", default=False)  # noqa: F405 - http://localhost
CELERY_TASK_ALWAYS_EAGER = env.bool("CELERY_TASK_ALWAYS_EAGER", default=True)
