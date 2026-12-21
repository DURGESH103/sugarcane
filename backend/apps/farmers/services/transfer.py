"""CSV / Excel import and export of farmers.

Import is all-or-nothing: every row is validated first; if any row has a problem nothing is
imported and the report lists each problem by row and column. Imported farmers are created as
approved (they are existing growers moving from an older system) and keep their Farmer ID
when the file has one.
"""

import csv
import io
from datetime import date, datetime

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from openpyxl import Workbook, load_workbook

from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core.exceptions import ServiceError
from apps.locations.models import Village

from .. import serializers as s
from .. import validators as v
from ..models import Farmer, RegistrationSource
from . import duplicates, lifecycle

IMPORT_COLUMNS = [
    # column, required, example
    ("farmer_code", False, "SCF-001001"),
    ("full_name", True, "Ganesh Rao Patil"),
    ("relation", False, "father"),
    ("relative_name", True, "Rao Patil"),
    ("mobile", True, "9876543210"),
    ("email", False, ""),
    ("date_of_birth", False, "1978-06-15"),
    ("gender", False, "male"),
    ("address_line", True, "House 12, Main Road"),
    ("state", False, "Maharashtra"),
    ("district", True, "Kolhapur"),
    ("taluka", True, "Karveer"),
    ("village", True, "Kalamba"),
    ("pincode", True, "416007"),
    ("account_holder_name", True, "Ganesh Rao Patil"),
    ("account_number", True, "123456789012"),
    ("ifsc", True, "SBIN0001234"),
    ("bank_name", True, "State Bank of India"),
    ("branch_name", False, "Kolhapur Main"),
]
COLUMN_NAMES = [c[0] for c in IMPORT_COLUMNS]
REQUIRED_COLUMNS = {c[0] for c in IMPORT_COLUMNS if c[1]}
_DATE_FORMATS = ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


# --------------------------------------------------------------------------- reading files
def _cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _header_key(value: str) -> str:
    return "_".join(str(value or "").strip().lower().replace("-", " ").split())


def read_rows(uploaded) -> list[dict]:
    name = (getattr(uploaded, "name", "") or "").lower()
    if uploaded.size > settings.FARMERS["DOCUMENT_MAX_BYTES"]:
        raise ServiceError(
            "The file is larger than 5 MB.", code="invalid_file", fields={"file": ["The file is too large."]}
        )
    raw = uploaded.read()
    if name.endswith(".xlsx") or raw[:2] == b"PK":
        rows = _read_xlsx(raw)
    elif name.endswith(".csv") or name.endswith(".txt"):
        rows = _read_csv(raw)
    else:
        raise ServiceError(
            "Upload a .csv or .xlsx file.", code="invalid_file", fields={"file": ["Upload a .csv or .xlsx file."]}
        )
    if not rows:
        raise ServiceError("The file has no rows.", code="invalid_file", fields={"file": ["The file has no rows."]})
    header = [_header_key(h) for h in rows[0]]
    missing = sorted(REQUIRED_COLUMNS - set(header))
    if missing:
        message = "Missing columns: " + ", ".join(missing) + ". Download the template for the expected layout."
        raise ServiceError(message, code="invalid_file", fields={"file": [message]})
    records = []
    for index, row in enumerate(rows[1:], start=2):
        values = {header[i]: _cell(row[i]) if i < len(row) else "" for i in range(len(header)) if header[i]}
        if any(values.values()):
            records.append({"_row": index, **values})
    limit = settings.FARMERS["IMPORT_MAX_ROWS"]
    if len(records) > limit:
        message = f"A file can have at most {limit} farmers. Split it into smaller files."
        raise ServiceError(message, code="invalid_file", fields={"file": [message]})
    return records


def _read_csv(raw: bytes) -> list[list]:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ServiceError("The CSV file could not be read. Save it as UTF-8.", code="invalid_file")
    return [row for row in csv.reader(io.StringIO(text))]


def _read_xlsx(raw: bytes) -> list[list]:
    try:
        workbook = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    except Exception as exc:
        raise ServiceError("The Excel file could not be read.", code="invalid_file") from exc
    try:
        sheet = workbook.worksheets[0]
        return [list(row) for row in sheet.iter_rows(values_only=True)]
    finally:
        workbook.close()


# --------------------------------------------------------------------------- validating rows
class _Villages:
    """Resolves state/district/taluka/village names to a village, cached for the whole file."""

    def __init__(self):
        self._cache = {}

    def find(self, state: str, district: str, taluka: str, village: str) -> Village | None:
        key = tuple(x.strip().casefold() for x in (state or "Maharashtra", district, taluka, village))
        if key not in self._cache:
            self._cache[key] = (
                Village.objects.select_related("taluka__district__state")
                .filter(
                    name__iexact=village.strip(),
                    taluka__name__iexact=taluka.strip(),
                    taluka__district__name__iexact=district.strip(),
                    taluka__district__state__name__iexact=(state or "Maharashtra").strip(),
                    is_active=True,
                )
                .first()
            )
        return self._cache[key]


def _parse_date(value: str):
    if not value:
        return None
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    raise ValueError


def _validate_row(record: dict, villages: _Villages, seen: dict) -> tuple[dict | None, list[dict]]:
    row = record["_row"]
    errors = []

    def err(field, message):
        errors.append({"row": row, "field": field, "message": message})

    village = None
    if all(record.get(k) for k in ("district", "taluka", "village")):
        village = villages.find(record.get("state", ""), record["district"], record["taluka"], record["village"])
        if village is None:
            err("village", "Village not found under this taluka and district. Add it under Locations first.")
    try:
        dob = _parse_date(record.get("date_of_birth", ""))
    except ValueError:
        dob = None
        err("date_of_birth", "Use the date format YYYY-MM-DD or DD-MM-YYYY.")
    relation = (record.get("relation") or "father").strip().upper()
    gender = (record.get("gender") or "").strip().upper()
    personal = s.StaffFarmerInputSerializer(
        data={
            "full_name": record.get("full_name", ""),
            "relation_type": relation,
            "relative_name": record.get("relative_name", ""),
            "mobile": record.get("mobile", ""),
            "email": record.get("email", ""),
            "date_of_birth": dob,
            "gender": gender,
            "address_line": record.get("address_line", ""),
            "village": village.pk if village else None,
            "pincode": record.get("pincode", ""),
        }
    )
    bank = s.BankInputSerializer(
        data={
            key: record.get(key, "")
            for key in ("account_holder_name", "account_number", "ifsc", "bank_name", "branch_name")
        }
    )
    for serializer in (personal, bank):
        if not serializer.is_valid():
            for field, messages in serializer.errors.items():
                if field == "village" and village is None:
                    continue  # already reported with a clearer message
                err(field, str(messages[0]))
    code = (record.get("farmer_code") or "").strip()
    if code:
        try:
            code = v.clean_farmer_code(code)
            if Farmer.objects.filter(farmer_code=code).exists():
                err("farmer_code", f"Farmer ID {code} already exists.")
            elif code in seen["codes"]:
                err("farmer_code", f"Farmer ID {code} is repeated (row {seen['codes'][code]}).")
            seen["codes"].setdefault(code, row)
        except DjangoValidationError as exc:
            err("farmer_code", exc.messages[0])
    if errors:
        return None, errors
    data = personal.validated_data
    bank_data = bank.validated_data
    if data["mobile"] in seen["mobiles"]:
        err("mobile", f"Mobile number is repeated (row {seen['mobiles'][data['mobile']]}).")
    else:
        seen["mobiles"][data["mobile"]] = row
        try:
            duplicates.ensure_mobile_available(data["mobile"])
        except ServiceError as exc:
            err("mobile", str(exc.detail))
    fingerprint = duplicates.bank_fingerprint(bank_data["account_number"], bank_data["ifsc"])
    if fingerprint in seen["banks"]:
        err("account_number", f"Bank account is repeated (row {seen['banks'][fingerprint]}).")
    else:
        seen["banks"][fingerprint] = row
        try:
            duplicates.ensure_bank_account_available(fingerprint)
        except ServiceError as exc:
            err("account_number", str(exc.detail))
    if errors:
        return None, errors
    return {"row": row, "data": dict(data), "bank": dict(bank_data), "farmer_code": code or None}, []


def run_import(actor, uploaded, *, commit: bool) -> dict:
    records = read_rows(uploaded)
    villages = _Villages()
    seen = {"mobiles": {}, "banks": {}, "codes": {}}
    valid, errors = [], []
    for record in records:
        item, row_errors = _validate_row(record, villages, seen)
        if item:
            valid.append(item)
        errors.extend(row_errors)
    report = {
        "total_rows": len(records),
        "valid_rows": len(valid),
        "error_rows": len({e["row"] for e in errors}),
        "errors": errors[:500],
        "preview": [
            {
                "row": item["row"],
                "farmer_code": item["farmer_code"],
                "full_name": item["data"]["full_name"],
                "mobile": item["data"]["mobile"],
                "village": item["data"]["village"].name,
            }
            for item in valid[:20]
        ],
        "imported": 0,
        "committed": False,
    }
    if not commit or errors:
        return report
    with transaction.atomic():
        for item in valid:
            lifecycle.create_farmer(
                actor,
                item["data"],
                item["bank"],
                source=RegistrationSource.IMPORT,
                approve_now=True,
                farmer_code=item["farmer_code"],
            )
        audit.record(
            AuditAction.FARMERS_IMPORTED,
            actor=actor,
            entity_type="farmers.Farmer",
            changes={"file": getattr(uploaded, "name", ""), "count": len(valid)},
        )
    report["imported"] = len(valid)
    report["committed"] = True
    return report


def template(fmt: str) -> tuple[bytes, str, str]:
    header = COLUMN_NAMES
    example = [c[2] for c in IMPORT_COLUMNS]
    if fmt == "xlsx":
        wb = Workbook()
        ws = wb.active
        ws.title = "Farmers"
        ws.append(header)
        ws.append(example)
        for column in ws.columns:  # text format keeps leading zeros and long numbers intact
            for cell in column:
                cell.number_format = "@"
            ws.column_dimensions[column[0].column_letter].width = 20
        notes = wb.create_sheet("Instructions")
        for line in IMPORT_INSTRUCTIONS:
            notes.append([line])
        buffer = io.BytesIO()
        wb.save(buffer)
        return buffer.getvalue(), "farmer-import-template.xlsx", XLSX_TYPE
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerow(example)
    return ("\ufeff" + out.getvalue()).encode("utf-8"), "farmer-import-template.csv", "text/csv; charset=utf-8"


IMPORT_INSTRUCTIONS = [
    "One farmer per row. Delete the example row before importing.",
    "Required columns: " + ", ".join(c[0] for c in IMPORT_COLUMNS if c[1]) + ".",
    "farmer_code: leave empty to generate a new Farmer ID, or give the farmer's existing ID.",
    "relation: father or husband. gender: male, female or other.",
    "date_of_birth: YYYY-MM-DD or DD-MM-YYYY. state defaults to Maharashtra.",
    "The village must already exist under its taluka and district (Locations page).",
    "Imported farmers are approved immediately and can sign in with their mobile number.",
    "If any row has a problem, nothing is imported: fix the rows listed and upload again.",
]
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


# --------------------------------------------------------------------------- export
EXPORT_COLUMNS = [
    ("Farmer ID", lambda f: f.farmer_code or ""),
    ("Application", lambda f: f.application_ref),
    ("Status", lambda f: f.get_status_display()),
    ("Full name", lambda f: f.full_name),
    ("Relation", lambda f: f.get_relation_type_display()),
    ("Father/husband name", lambda f: f.relative_name),
    ("Mobile", lambda f: f.mobile),
    ("Email", lambda f: f.email),
    ("Date of birth", lambda f: f.date_of_birth.isoformat() if f.date_of_birth else ""),
    ("Gender", lambda f: f.get_gender_display() if f.gender else ""),
    ("Address", lambda f: f.address_line),
    ("Village", lambda f: f.village.name),
    ("Taluka", lambda f: f.village.taluka.name),
    ("District", lambda f: f.village.taluka.district.name),
    ("State", lambda f: f.village.taluka.district.state.name),
    ("PIN code", lambda f: f.pincode),
    ("Bank", lambda f: _bank(f, "bank_name")),
    ("Branch", lambda f: _bank(f, "branch_name")),
    ("IFSC", lambda f: _bank(f, "ifsc")),
    ("Account number", lambda f: _bank(f, "masked_number")),
    ("Bank verified", lambda f: "Yes" if _bank(f, "is_verified") else "No"),
    ("Registered via", lambda f: f.get_source_display()),
    ("Registered on", lambda f: f.registered_at.date().isoformat()),
]
EXPORT_MAX_ROWS = 50_000


def _bank(farmer, attr):
    bank = getattr(farmer, "bank_account", None)
    return getattr(bank, attr, "") if bank else ""


def _safe(value) -> str:
    """Neutralise spreadsheet formula injection."""
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_FORMULA_PREFIXES) else text


def export(actor, queryset, fmt: str, filters: dict) -> tuple[bytes, str, str]:
    rows = list(queryset[: EXPORT_MAX_ROWS + 1])
    if len(rows) > EXPORT_MAX_ROWS:
        raise ServiceError(
            f"Too many farmers to export at once (limit {EXPORT_MAX_ROWS}). Narrow the filters.",
            code="export_too_large",
        )
    header = [c[0] for c in EXPORT_COLUMNS]
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    if fmt == "xlsx":
        wb = Workbook(write_only=True)
        ws = wb.create_sheet("Farmers")
        ws.append(header)
        for farmer in rows:
            ws.append([_safe(fn(farmer)) for _, fn in EXPORT_COLUMNS])
        buffer = io.BytesIO()
        wb.save(buffer)
        content, filename, content_type = buffer.getvalue(), f"farmers-{stamp}.xlsx", XLSX_TYPE
    else:
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(header)
        for farmer in rows:
            writer.writerow([_safe(fn(farmer)) for _, fn in EXPORT_COLUMNS])
        content = ("\ufeff" + out.getvalue()).encode("utf-8")
        filename, content_type = f"farmers-{stamp}.csv", "text/csv; charset=utf-8"
    audit.record(
        AuditAction.FARMERS_EXPORTED,
        actor=actor,
        entity_type="farmers.Farmer",
        changes={"format": fmt, "count": len(rows), "filters": filters},
    )
    return content, filename, content_type
