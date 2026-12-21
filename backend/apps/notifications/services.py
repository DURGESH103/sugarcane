from django.db.models import QuerySet
from django.utils import timezone

from .models import Notification, NotificationCategory


def notify(user, title: str, body: str = "", *, category=NotificationCategory.SYSTEM, link: str = "") -> Notification:
    return Notification.objects.create(user=user, title=title[:150], body=body[:500], category=category, link=link)


def mark_read(notification: Notification) -> Notification:
    if notification.read_at is None:
        notification.read_at = timezone.now()
        notification.save(update_fields=["read_at"])
    return notification


def mark_all_read(queryset: QuerySet) -> int:
    return queryset.filter(read_at__isnull=True).update(read_at=timezone.now())
