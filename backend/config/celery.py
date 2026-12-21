"""Celery application.

Development on Windows: run the worker with ``--pool=solo`` (Celery does not
officially support Windows; production workers run on Linux).
"""

import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

app = Celery("sugarcane")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
