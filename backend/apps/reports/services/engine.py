"""Running a report and exporting it (Excel, CSV, PDF) with the factory's details on top."""

from __future__ import annotations

import csv
import io
from datetime import date
from decimal import Decimal

from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.procurement.services.reports import EXPORT_MAX_ROWS, XLSX_TYPE, _safe

from ..models import FactoryProfile
from . import filters as filter_service
from .definitions import REPORTS, Column, Report, Result

FORMATS = ("xlsx", "csv", "pdf")


def get(key: str) -> Report:
    report = REPORTS.get(key)
    if report is None:
        raise ServiceError("There is no such report.", code="not_found", status_code=404)
    return report


def visible_reports(user) -> list[Report]:
    return [r for r in REPORTS.values() if user.has_app_permission(r.permission)]


def check_access(report: Report, user, *, export: bool = False) -> None:
    needed = report.export_permission if export else report.permission
    if not (user.has_app_permission(report.permission) and user.has_app_permission(needed)):
        raise ServiceError(
            "You do not have permission to export this report."
            if export
            else "You do not have permission to see this report.",
            code="permission_denied",
            status_code=403,
        )


def run(report: Report, params, user) -> tuple[filter_service.Filters, Result]:
    f = filter_service.parse(params, report.filters, report.required)
    return f, report.build(f, user)


def rows(result: Result, start: int = 0, stop: int | None = None) -> list[dict]:
    return [result.shape(r) for r in result.source[start:stop]]


# --------------------------------------------------------------------------- formatting
def as_json(value, kind: str):
    """API values: decimals as fixed strings (no float rounding), dates as ISO text."""
    if value is None:
        return None
    if isinstance(value, Decimal) or kind in ("money", "qtl"):
        return f"{Decimal(value):.2f}"
    if isinstance(value, date):
        return value.isoformat()
    return value


def json_row(row: dict, columns: list[Column]) -> dict:
    return {c.key: as_json(row.get(c.key), c.kind) for c in columns}


def _indian(value: Decimal) -> str:
    sign = "-" if value < 0 else ""
    whole, _, paise = f"{abs(value):.2f}".partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join([*groups, tail])
    return f"{sign}{whole}.{paise}"


def as_text(value, kind: str) -> str:
    """Printed values (PDF): Indian digit grouping, dd-mm-yyyy dates."""
    if value is None or value == "":
        return ""
    if kind == "money":
        return _indian(Decimal(value))
    if kind == "qtl":
        return _indian(Decimal(value))
    if isinstance(value, date):
        return value.strftime("%d-%m-%Y")
    if isinstance(value, int) and not isinstance(value, bool):
        return _indian(Decimal(value)).removesuffix(".00")
    return str(value)


def _cell(value, kind: str):
    """Spreadsheet cells: numbers stay numbers; text is protected against formula injection."""
    if value is None:
        return ""
    if isinstance(value, date):
        return value.strftime("%d-%m-%Y")
    return _safe(value)


def column_header(c: Column) -> str:
    return f"{c.label} (Rs.)" if c.kind == "money" else c.label


# --------------------------------------------------------------------------- header
def header_lines(report: Report, f: filter_service.Filters, user) -> list[str]:
    profile = FactoryProfile.load()
    lines = [profile.display_name]
    if profile.address:
        lines.append(profile.address)
    contact = " · ".join(x for x in (profile.phone, profile.email) if x)
    if contact:
        lines.append(contact)
    if profile.gstin:
        lines.append(f"GSTIN {profile.gstin}")
    lines.append(report.title)
    applied = "; ".join(f"{a['label']}: {a['value']}" for a in f.applied) or "No filters (all records)"
    lines.append(f"Filters: {applied}")
    lines.append(f"Date basis: {report.date_basis}")
    lines.append(f"Generated {timezone.localtime():%d-%m-%Y %H:%M} by {user.full_name}")
    return lines


# --------------------------------------------------------------------------- export
def export(report: Report, params, fmt: str, user) -> tuple[bytes, str, str]:
    if fmt not in FORMATS:
        raise ServiceError("Choose Excel, CSV or PDF.", code="validation_error", fields={"format": ["Not supported."]})
    check_access(report, user, export=True)
    f, result = run(report, params, user)
    if result.count > EXPORT_MAX_ROWS:
        raise ServiceError(
            f"This report has {result.count:,} rows; exports are limited to {EXPORT_MAX_ROWS:,}. Narrow the filters.",
            code="too_many_rows",
        )
    columns = report.columns(user)
    data = rows(result)
    header = header_lines(report, f, user)
    name = f"{report.key}-{timezone.localdate().isoformat()}.{fmt}"
    if fmt == "xlsx":
        content, ctype = _xlsx(report, header, columns, data, result), XLSX_TYPE
    elif fmt == "csv":
        content, ctype = _csv(header, columns, data, result), "text/csv; charset=utf-8"
    else:
        content, ctype = _pdf(report, header, columns, data, result), "application/pdf"
    audit.record(
        AuditAction.REPORT_EXPORTED,
        actor=user,
        entity_type="reports.Report",
        entity_id=report.key,
        entity_label=report.title,
        changes={"format": fmt, "rows": len(data), "filters": f.as_params()},
    )
    return content, name, ctype


def _total_row(columns: list[Column], result: Result) -> list | None:
    if not result.totals:
        return None
    row = []
    for i, c in enumerate(columns):
        if c.key in result.totals:
            row.append(result.totals[c.key])
        else:
            row.append("Total" if i == 0 else "")
    return row


def _csv(header, columns, data, result) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)
    for line in header:
        w.writerow([_safe(line)])
    w.writerow([])
    w.writerow([column_header(c) for c in columns])
    for r in data:
        w.writerow([_cell(r.get(c.key), c.kind) for c in columns])
    total = _total_row(columns, result)
    if total:
        w.writerow([_safe(v) for v in total])
    if result.summary:
        w.writerow([])
        for s in result.summary:
            w.writerow([_safe(s["label"]), _cell(s["value"], s["kind"])])
    return ("\ufeff" + out.getvalue()).encode("utf-8")


def _xlsx(report, header, columns, data, result) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = report.title[:31]
    bold = Font(bold=True)
    for i, line in enumerate(header):
        ws.append([_safe(line)])
        if i == 0:
            ws.cell(row=ws.max_row, column=1).font = Font(bold=True, size=14)
    ws.append([])
    ws.append([column_header(c) for c in columns])
    head_row = ws.max_row
    fill = PatternFill("solid", fgColor="EEF2F0")
    for cell in ws[head_row]:
        cell.font, cell.fill = bold, fill
    formats = {"money": "#,##0.00", "qtl": "#,##0.00", "int": "#,##0"}
    for r in data:
        ws.append([_cell(r.get(c.key), c.kind) for c in columns])
        for j, c in enumerate(columns, start=1):
            if c.kind in formats:
                ws.cell(row=ws.max_row, column=j).number_format = formats[c.kind]
    total = _total_row(columns, result)
    if total:
        ws.append([_safe(v) for v in total])
        for j, c in enumerate(columns, start=1):
            cell = ws.cell(row=ws.max_row, column=j)
            cell.font = bold
            if c.kind in formats:
                cell.number_format = formats[c.kind]
    if result.summary:
        ws.append([])
        for s in result.summary:
            ws.append([_safe(s["label"]), _cell(s["value"], s["kind"])])
    ws.freeze_panes = ws.cell(row=head_row + 1, column=1)
    for j, c in enumerate(columns, start=1):
        width = max(len(column_header(c)), *(len(str(r.get(c.key) or "")) for r in data[:500]), 8)
        ws.column_dimensions[ws.cell(row=head_row, column=j).column_letter].width = min(width + 2, 45)
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _pdf(report, header, columns, data, result) -> bytes:
    from xml.sax.saxutils import escape

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    wide = len(columns) > 7
    size = landscape(A4) if wide else A4
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=size,
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=12 * mm,
        bottomMargin=14 * mm,
        title=report.title,
    )
    styles = getSampleStyleSheet()
    from reportlab.lib.enums import TA_RIGHT

    small = styles["BodyText"].clone("small", fontSize=7.5, leading=9)
    right = small.clone("right", alignment=TA_RIGHT)
    meta = styles["BodyText"].clone("meta", fontSize=8.5, leading=11)
    story = []
    profile = FactoryProfile.load()
    if profile.logo:
        try:
            with profile.logo.open("rb") as fh:
                story.append(Image(io.BytesIO(fh.read()), width=18 * mm, height=18 * mm, kind="proportional"))
        except OSError:
            pass  # a missing logo file must not stop the report
    story.append(Paragraph(escape(header[0]), styles["Title"]))
    title_index = header.index(report.title)
    for line in header[1:title_index]:
        story.append(Paragraph(escape(line), meta))
    story.append(Paragraph(escape(report.title), styles["Heading2"]))
    for line in header[title_index + 1 :]:
        story.append(Paragraph(escape(line), meta))
    story.append(Spacer(1, 3 * mm))
    if result.summary:
        summary = Table(
            [
                [Paragraph(f"<b>{escape(s['label'])}</b>", small), as_text(s["value"], s["kind"])]
                for s in result.summary
            ],
            hAlign="LEFT",
        )
        summary.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 8), ("ALIGN", (1, 0), (1, -1), "RIGHT")]))
        story += [summary, Spacer(1, 4 * mm)]
    numeric = {"money", "qtl", "int"}

    def para(text: str, c: Column, bold: bool = False):
        body = f"<b>{escape(text)}</b>" if bold else escape(text)
        return Paragraph(body, right if c.kind in numeric else small)

    table = [[para(column_header(c), c, True) for c in columns]]
    for r in data:
        table.append([para(as_text(r.get(c.key), c.kind), c) for c in columns])
    total = _total_row(columns, result)
    if total:
        table.append(
            [
                para(as_text(v, c.kind) if c.key in result.totals else str(v), c, True)
                for v, c in zip(total, columns, strict=True)
            ]
        )
    if len(table) == 1:
        table.append([Paragraph("No records match these filters.", small)] + [""] * (len(columns) - 1))
    grid = Table(table, repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef2f0")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#d5dbd8")),
    ]
    if total:
        style.append(("LINEABOVE", (0, -1), (-1, -1), 0.6, colors.black))
    grid.setStyle(TableStyle(style))
    story.append(grid)

    def footer(canvas, doc_):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.drawString(12 * mm, 8 * mm, f"{report.title} · amounts in Indian rupees, weights in quintals")
        canvas.drawRightString(size[0] - 12 * mm, 8 * mm, f"Page {doc_.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()
