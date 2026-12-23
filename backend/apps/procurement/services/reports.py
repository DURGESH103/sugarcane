"""Delivery reports (totals grouped by day, village, variety…) and CSV / Excel exports."""

import csv
import io
from datetime import datetime
from decimal import Decimal

from django.db.models import Count, DecimalField, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from openpyxl import Workbook

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError

from ..models import DeliveryStatus

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
EXPORT_MAX_ROWS = 50_000
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

GROUPS = {
    # key: (value field, label field, ordering)
    "day": ("delivery_date", "delivery_date", "delivery_date"),
    "village": ("farmer__village_id", "farmer__village__name", "farmer__village__name"),
    "district": (
        "farmer__village__taluka__district_id",
        "farmer__village__taluka__district__name",
        "farmer__village__taluka__district__name",
    ),
    "variety": ("variety_id", "variety__code", "variety__code"),
    "status": ("status", "status", "status"),
    "transporter": ("transporter_id", "transporter__name", "transporter__name"),
    "farmer": ("farmer_id", "farmer__full_name", "farmer__full_name"),
}


def _status_counts() -> dict:
    return {f"n_{code.lower()}": Count("id", filter=Q(status=code)) for code in DeliveryStatus.values}


def _row_totals(row: dict) -> dict:
    return {
        "deliveries": row["deliveries"],
        "by_status": {code: row[f"n_{code.lower()}"] for code in DeliveryStatus.values},
        "accepted_weight_kg": row["accepted_weight_kg"],
        "farmers": row["farmers"],
    }


def build_report(queryset, group_by: str) -> dict:
    if group_by not in GROUPS:
        raise ServiceError(
            f"Group by one of: {', '.join(GROUPS)}.", code="validation_error", fields={"group_by": ["Not supported."]}
        )
    value_field, label_field, order = GROUPS[group_by]
    aggregates = {
        "deliveries": Count("id"),
        "accepted_weight_kg": Coalesce(
            Sum("accepted_weight_kg"), Value(Decimal("0")), output_field=DecimalField(max_digits=16, decimal_places=3)
        ),
        "farmers": Count("farmer_id", distinct=True),
        **_status_counts(),
    }
    fields = [value_field] if value_field == label_field else [value_field, label_field]
    rows = []
    for row in queryset.order_by().values(*fields).annotate(**aggregates).order_by(order):
        key = row[value_field]
        label = row[label_field]
        if group_by == "status":
            label = DeliveryStatus(key).label
        elif group_by == "day":
            key = label = key.isoformat()
        elif label is None:
            label = "Not recorded"
        rows.append({"key": key, "label": str(label), **_row_totals(row)})
    total = queryset.order_by().aggregate(**aggregates)
    return {"group_by": group_by, "rows": rows, "totals": _row_totals(total)}


def _safe(value):
    """Numbers stay numbers (so spreadsheets can total them); text is neutralised against formula injection."""
    if isinstance(value, (int, Decimal)) and not isinstance(value, bool):
        return value
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_FORMULA_PREFIXES) else text


def _quintals(kg):
    return "" if kg is None else (Decimal(kg) / 100).quantize(Decimal("0.01"))


def _local(dt) -> str:
    return timezone.localtime(dt).strftime("%Y-%m-%d %H:%M") if dt else ""


DELIVERY_COLUMNS = [
    ("Delivery ID", lambda d: d.delivery_number),
    ("Season", lambda d: d.season.name),
    ("Delivery date", lambda d: d.delivery_date.isoformat()),
    ("Arrival time", lambda d: _local(d.arrived_at)),
    ("Farmer ID", lambda d: d.farmer.farmer_code or d.farmer.application_ref),
    ("Farmer name", lambda d: d.farmer.full_name),
    ("Village", lambda d: d.farmer.village.name),
    ("Crop registration", lambda d: d.crop.registration_number if d.crop else ""),
    ("Variety", lambda d: d.variety.code),
    ("Vehicle", lambda d: d.vehicle.registration_number if d.vehicle else ""),
    ("Transporter", lambda d: d.transporter.name if d.transporter else ""),
    ("Slip number", lambda d: d.slip_number),
    ("Status", lambda d: d.get_status_display()),
    ("Weighment", lambda d: d.get_weighment_status_display()),
    ("Accepted weight (quintals)", lambda d: _quintals(d.accepted_weight_kg)),
    ("Reason", lambda d: d.status_reason),
]


def _write(header: list[str], rows: list[list], fmt: str, name: str, sheet: str) -> tuple[bytes, str, str]:
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    if fmt == "xlsx":
        wb = Workbook(write_only=True)
        ws = wb.create_sheet(sheet)
        ws.append(header)
        for row in rows:
            ws.append([_safe(v) for v in row])
        buffer = io.BytesIO()
        wb.save(buffer)
        return buffer.getvalue(), f"{name}-{stamp}.xlsx", XLSX_TYPE
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    for row in rows:
        writer.writerow([_safe(v) for v in row])
    return ("\ufeff" + out.getvalue()).encode("utf-8"), f"{name}-{stamp}.csv", "text/csv; charset=utf-8"


def export_deliveries(actor, queryset, fmt: str, filters: dict) -> tuple[bytes, str, str]:
    deliveries = list(queryset[: EXPORT_MAX_ROWS + 1])
    if len(deliveries) > EXPORT_MAX_ROWS:
        raise ServiceError(
            f"Too many deliveries to export at once (limit {EXPORT_MAX_ROWS}). Narrow the filters.",
            code="export_too_large",
        )
    rows = [[fn(d) for _, fn in DELIVERY_COLUMNS] for d in deliveries]
    result = _write([c[0] for c in DELIVERY_COLUMNS], rows, fmt, "deliveries", "Deliveries")
    audit.record(
        AuditAction.DELIVERIES_EXPORTED,
        actor=actor,
        entity_type="procurement.CaneDelivery",
        changes={"format": fmt, "count": len(rows), "filters": filters, "kind": "list"},
    )
    return result


def export_report(actor, report: dict, fmt: str, filters: dict) -> tuple[bytes, str, str]:
    header = [
        report["group_by"].capitalize(),
        "Deliveries",
        "Farmers",
        *[DeliveryStatus(code).label for code in DeliveryStatus.values],
        "Accepted weight (quintals)",
    ]

    def line(label, totals):
        return [
            label,
            totals["deliveries"],
            totals["farmers"],
            *[totals["by_status"][code] for code in DeliveryStatus.values],
            _quintals(totals["accepted_weight_kg"]),
        ]

    rows = [line(row["label"], row) for row in report["rows"]]
    rows.append(line("Total", report["totals"]))
    result = _write(header, rows, fmt, f"delivery-report-{report['group_by']}", "Report")
    audit.record(
        AuditAction.DELIVERIES_EXPORTED,
        actor=actor,
        entity_type="procurement.CaneDelivery",
        changes={"format": fmt, "filters": filters, "kind": "report", "group_by": report["group_by"]},
    )
    return result
