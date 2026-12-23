"""Filters shared across modules."""

from datetime import datetime, time, timedelta

import django_filters
from django.utils import timezone


def local_day_start(day) -> datetime:
    """Midnight of ``day`` in the factory's time zone, as an aware datetime."""
    return timezone.make_aware(datetime.combine(day, time.min), timezone.get_current_timezone())


class LocalDateFilter(django_filters.DateFilter):
    """Filter a date-time column by a calendar date in the factory's time zone.

    Django's ``__date`` lookups make MySQL convert time zones itself, which needs MySQL's time zone
    tables; without them every row silently fails to match. This compares against the day's start
    and end instead, which works on any MySQL installation and can use an index.

    ``bound="from"`` keeps rows on or after the date, ``bound="to"`` rows on or before it.
    """

    def __init__(self, *args, bound: str = "from", **kwargs):
        if bound not in ("from", "to"):
            raise ValueError("bound must be 'from' or 'to'")
        self.bound = bound
        super().__init__(*args, **kwargs)

    def filter(self, qs, value):
        if value in (None, ""):
            return qs
        if self.bound == "from":
            return qs.filter(**{f"{self.field_name}__gte": local_day_start(value)})
        return qs.filter(**{f"{self.field_name}__lt": local_day_start(value + timedelta(days=1))})
