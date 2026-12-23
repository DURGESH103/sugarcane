from celery import shared_task

from . import delivery


@shared_task(name="notifications.deliver", ignore_result=True)
def deliver(delivery_id: int) -> str:
    """Send one queued SMS or email; on a temporary failure schedule the next try with backoff."""
    outcome = delivery.attempt(delivery_id)
    if outcome == delivery.RETRY:
        from .models import NotificationDelivery

        attempts = NotificationDelivery.objects.filter(pk=delivery_id).values_list("attempts", flat=True).first() or 1
        deliver.apply_async((delivery_id,), countdown=delivery.retry_delay(attempts))
    return outcome


@shared_task(name="notifications.send_queued", ignore_result=True)
def send_queued(limit: int = 200) -> int:
    """Sweep for messages left queued (queue outage, worker restart). Safe to schedule every few minutes."""
    from .models import DeliveryStatus, NotificationDelivery

    sent = 0
    ids = (
        NotificationDelivery.objects.filter(status=DeliveryStatus.QUEUED)
        .order_by("created_at")
        .values_list("pk", flat=True)[:limit]
    )
    for pk in list(ids):
        if delivery.attempt(pk) == delivery.SENT:
            sent += 1
    return sent
