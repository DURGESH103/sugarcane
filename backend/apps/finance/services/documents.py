"""The farmer's account statement as PDF or CSV, built from the ledger (oldest first, running balance)."""

import csv
import io
from decimal import Decimal

from django.conf import settings
from django.utils import timezone

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.farmers.models import Farmer
from apps.procurement.services.reports import _safe

from ..models import LedgerEntry
from .statements import farmer_statement


def _rupees(value) -> str:
    """₹1,23,456.78 in the Indian grouping (ReportLab's built-in fonts have no ₹ sign, so 'Rs.')."""
    value = Decimal(value)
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
    return f"{sign}Rs. {whole}.{paise}"


def _lines(farmer: Farmer, season_id: int | None):
    qs = LedgerEntry.objects.filter(farmer=farmer).select_related("season").order_by("entry_date", "id")
    if season_id:
        qs = qs.filter(season_id=season_id)
    running = Decimal("0")
    for entry in qs:
        running += entry.amount
        yield entry, running


def statement_csv(actor, farmer: Farmer, season_id: int | None) -> tuple[bytes, str, str]:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Date", "Type", "Details", "Season", "Credit (Rs.)", "Debit (Rs.)", "Balance (Rs.)"])
    for entry, running in _lines(farmer, season_id):
        credit = f"{entry.amount:.2f}" if entry.amount > 0 else ""
        debit = f"{-entry.amount:.2f}" if entry.amount < 0 else ""
        writer.writerow(
            [
                _safe(v)
                for v in (
                    entry.entry_date.isoformat(),
                    entry.get_entry_type_display(),
                    entry.description,
                    entry.season.name if entry.season else "",
                    credit,
                    debit,
                    f"{running:.2f}",
                )
            ]
        )
    _log(actor, farmer, "csv", season_id)
    return ("\ufeff" + out.getvalue()).encode("utf-8"), _filename(farmer, "csv"), "text/csv; charset=utf-8"


def _filename(farmer: Farmer, ext: str) -> str:
    return f"statement-{farmer.farmer_code or farmer.application_ref}-{timezone.localdate().isoformat()}.{ext}"


def _log(actor, farmer, fmt, season_id) -> None:
    audit.record(
        AuditAction.STATEMENT_DOWNLOADED, actor=actor, entity=farmer, changes={"format": fmt, "season": season_id}
    )


def statement_pdf(actor, farmer: Farmer, season_id: int | None, season_name: str = "") -> tuple[bytes, str, str]:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    summary = farmer_statement(farmer, season_id)
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
        title="Farmer account statement",
    )
    styles = getSampleStyleSheet()
    small = styles["BodyText"].clone("small", fontSize=8, leading=10)
    story = [
        Paragraph(settings.FACTORY_NAME or "SugarCane Connect", styles["Title"]),
        Paragraph("Cane payment account statement", styles["Heading2"]),
        Paragraph(
            f"{farmer.full_name} &nbsp;·&nbsp; Farmer ID {farmer.farmer_code or farmer.application_ref} &nbsp;·&nbsp; "
            f"{farmer.village.name} &nbsp;·&nbsp; {season_name or 'All seasons'} &nbsp;·&nbsp; printed {timezone.localtime().strftime('%d %b %Y %H:%M')}",
            styles["BodyText"],
        ),
        Spacer(1, 4 * mm),
    ]
    totals = [
        [
            "Accepted cane",
            f"{Decimal(summary['accepted_kg']) / 1000:.3f} t ({summary['accepted_deliveries']} deliveries)",
        ],
        ["Cane amount", _rupees(summary["cane_amount"])],
        ["Adjustments", _rupees(summary["adjustments"])],
        ["Advances", _rupees(-Decimal(summary["advances"]))],
        ["Deductions", _rupees(-Decimal(summary["deductions"]))],
        ["Payments received", _rupees(-Decimal(summary["payments"]))],
        ["Balance", _rupees(summary["balance"])],
    ]
    summary_table = Table(totals, colWidths=[50 * mm, 70 * mm])
    summary_table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("LINEABOVE", (0, -1), (-1, -1), 0.6, colors.black),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
            ]
        )
    )
    story += [summary_table, Spacer(1, 6 * mm)]
    rows = [["Date", "Details", "Credit", "Debit", "Balance"]]
    for entry, running in _lines(farmer, season_id):
        rows.append(
            [
                entry.entry_date.strftime("%d-%m-%Y"),
                Paragraph(f"<b>{entry.get_entry_type_display()}</b><br/>{entry.description}", small),
                _rupees(entry.amount) if entry.amount > 0 else "",
                _rupees(-entry.amount) if entry.amount < 0 else "",
                _rupees(running),
            ]
        )
    if len(rows) == 1:
        rows.append(["", Paragraph("No entries yet.", small), "", "", ""])
    ledger = Table(rows, colWidths=[20 * mm, 80 * mm, 27 * mm, 27 * mm, 28 * mm], repeatRows=1)
    ledger.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eef2f0")),
                ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#d5dbd8")),
            ]
        )
    )
    story += [
        ledger,
        Spacer(1, 6 * mm),
        Paragraph("Generated from the farmer ledger. Amounts are in Indian rupees.", small),
    ]
    doc.build(story)
    _log(actor, farmer, "pdf", season_id)
    return buffer.getvalue(), _filename(farmer, "pdf"), "application/pdf"
