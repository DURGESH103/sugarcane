"""Weighbridge reports and exports: completed weighments grouped by day, weighbridge, operator or source."""

from decimal import Decimal

from django.db.models import Count, DecimalField, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.procurement.services.reports import EXPORT_MAX_ROWS, _write

from ..models import WeightSource

GROUPS = {
    "day": ("confirmed_on", "confirmed_on"),
    "device": ("gross_device_id", "gross_device__code"),
    "operator": ("gross_operator_id", "gross_operator__full_name"),
    "variety": ("delivery__variety_id", "delivery__variety__code"),
}


def _sum(field: str):
    return Coalesce(Sum(field), Value(Decimal("0")), output_field=DecimalField(max_digits=16, decimal_places=3))


def _aggregates() -> dict:
    manual = Q(gross_source=WeightSource.MANUAL) | Q(tare_source=WeightSource.MANUAL)
    return {
        "weighments": Count("id"),
        "net_kg": _sum("net_kg"),
        "gross_kg": _sum("effective_gross_kg"),
        "tare_kg": _sum("effective_tare_kg"),
        "manual": Count("id", filter=manual),
        "corrected": Count("id", filter=Q(corrections__status="APPROVED"), distinct=True),
    }


def build_report(queryset, group_by: str) -> dict:
    if group_by not in GROUPS:
        raise ServiceError(
            f"Group by one of: {', '.join(GROUPS)}.", code="validation_error", fields={"group_by": ["Not supported."]}
        )
    key_field, label_field = GROUPS[group_by]
    qs = queryset.order_by()
    fields = [key_field] if key_field == label_field else [key_field, label_field]
    rows = []
    for row in qs.values(*fields).annotate(**_aggregates()).order_by(label_field):
        key, label = row[key_field], row[label_field]
        if group_by == "day" and key:
            key = label = key.isoformat()
        rows.append(
            {
                "key": key,
                "label": str(label) if label is not None else "Not recorded",
                **{k: row[k] for k in ("weighments", "net_kg", "gross_kg", "tare_kg", "manual", "corrected")},
            }
        )
    totals = queryset.order_by().aggregate(**_aggregates())
    return {"group_by": group_by, "rows": rows, "totals": totals}


def _q(kg) -> Decimal | str:
    return "" if kg is None else (Decimal(kg) / 100).quantize(Decimal("0.01"))


def _local(dt) -> str:
    return timezone.localtime(dt).strftime("%Y-%m-%d %H:%M") if dt else ""


COLUMNS = [
    ("Slip number", lambda w: w.slip_number),
    ("Delivery ID", lambda w: w.delivery.delivery_number),
    ("Season", lambda w: w.season.name),
    ("Farmer ID", lambda w: w.farmer.farmer_code or ""),
    ("Farmer name", lambda w: w.farmer.full_name),
    ("Vehicle", lambda w: w.vehicle_number),
    ("Weighbridge", lambda w: w.gross_device.code if w.gross_device else ""),
    ("Gross time", lambda w: _local(w.gross_at)),
    ("Gross (kg)", lambda w: w.effective_gross_kg),
    ("Gross source", lambda w: w.get_gross_source_display()),
    ("Tare time", lambda w: _local(w.tare_at)),
    ("Tare (kg)", lambda w: w.effective_tare_kg),
    ("Tare source", lambda w: w.get_tare_source_display() if w.tare_source else ""),
    ("Net (kg)", lambda w: w.net_kg),
    ("Net (quintals)", lambda w: _q(w.net_kg)),
    (
        "Corrected",
        lambda w: "Yes" if (w.effective_gross_kg != w.gross_kg or w.effective_tare_kg != w.tare_kg) else "No",
    ),
    ("Status", lambda w: w.get_status_display()),
    ("Gross operator", lambda w: w.gross_operator.full_name if w.gross_operator else ""),
    ("Confirmed", lambda w: _local(w.confirmed_at)),
]


def export_weighments(actor, queryset, fmt: str, filters: dict) -> tuple[bytes, str, str]:
    rows = list(queryset[: EXPORT_MAX_ROWS + 1])
    if len(rows) > EXPORT_MAX_ROWS:
        raise ServiceError(
            f"Too many weighments to export at once (limit {EXPORT_MAX_ROWS}). Narrow the filters.",
            code="export_too_large",
        )
    data = [[fn(w) for _, fn in COLUMNS] for w in rows]
    result = _write([c[0] for c in COLUMNS], data, fmt, "weighments", "Weighments")
    audit.record(
        AuditAction.WEIGHMENTS_EXPORTED,
        actor=actor,
        entity_type="weighbridge.Weighment",
        changes={"format": fmt, "count": len(data), "filters": filters, "kind": "list"},
    )
    return result


def export_report(actor, report: dict, fmt: str, filters: dict) -> tuple[bytes, str, str]:
    header = [
        report["group_by"].capitalize(),
        "Weighments",
        "Net (quintals)",
        "Gross (kg)",
        "Tare (kg)",
        "Net (kg)",
        "Manual",
        "Corrected",
    ]

    def line(label, r):
        return [
            label,
            r["weighments"],
            _q(r["net_kg"]),
            r["gross_kg"],
            r["tare_kg"],
            r["net_kg"],
            r["manual"],
            r["corrected"],
        ]

    data = [line(r["label"], r) for r in report["rows"]] + [line("Total", report["totals"])]
    result = _write(header, data, fmt, f"weighbridge-report-{report['group_by']}", "Report")
    audit.record(
        AuditAction.WEIGHMENTS_EXPORTED,
        actor=actor,
        entity_type="weighbridge.Weighment",
        changes={"format": fmt, "filters": filters, "kind": "report", "group_by": report["group_by"]},
    )
    return result
