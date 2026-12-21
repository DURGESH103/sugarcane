from celery import shared_task


@shared_task(name="core.ping")
def ping() -> str:
    """Trivial task used to verify that a Celery worker is processing jobs."""
    return "pong"
