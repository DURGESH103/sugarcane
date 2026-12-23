import django_filters

from apps.core.filters import LocalDateFilter

from .models import AuditAction, AuditLog


class AuditLogFilter(django_filters.FilterSet):
    action = django_filters.MultipleChoiceFilter(choices=AuditAction.choices)
    actor = django_filters.NumberFilter(field_name="actor_id")
    entity_type = django_filters.CharFilter()
    entity_id = django_filters.CharFilter()
    date_from = LocalDateFilter(field_name="created_at", bound="from")
    date_to = LocalDateFilter(field_name="created_at", bound="to")

    class Meta:
        model = AuditLog
        fields = ["action", "actor", "entity_type", "entity_id", "date_from", "date_to"]
