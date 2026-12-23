"""Farmer payments: prepare → approve (another person) → paid (bank reference) or failed.

No money is moved by this system: approved bank transfers are exported as a file for the bank's
portal, and the bank's result is recorded (by hand or from the bank's response file).

Rules
-----
* A payment can never exceed what is outstanding after the other open payments.
* Paid payments are posted to the ledger and allocated to the farmer's deliveries, oldest first; a
  delivery can never be allocated more than it was credited.
* A paid payment is undone by a reversal (new ledger line), never by editing.
* Every step locks the farmer's account, so concurrent operations run one at a time.
"""

import csv
import io
from collections import OrderedDict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Min, Sum
from django.utils import timezone

from apps.accounts.constants import Perm
from apps.audit import services as audit
from apps.audit.models import AuditAction
from apps.core import crypto
from apps.core.exceptions import ServiceError
from apps.farmers.models import Farmer, FarmerStatus
from apps.notifications import events
from apps.notifications.models import NotificationEvent

from ..models import (
    EntryType,
    LedgerEntry,
    Payment,
    PaymentAllocation,
    PaymentEvent,
    PaymentMethod,
    PaymentStatus,
    ReconciliationStatus,
)
from .common import (
    ZERO,
    actor_label,
    available_to_pay,
    conflict,
    ensure_other_person,
    error,
    lock_account,
    money,
    next_number,
    post,
    require_reason,
)


def _event(payment: Payment, event: str, label: str, actor, remarks: str = "", details: dict | None = None) -> None:
    PaymentEvent.objects.create(
        payment=payment,
        event=event,
        label=label,
        actor=actor if getattr(actor, "pk", None) else None,
        actor_label=actor_label(actor),
        remarks=(remarks or "")[:500],
        details=details or {},
    )


def _lock(payment: Payment) -> Payment:
    return Payment.objects.select_for_update().select_related("farmer").get(pk=payment.pk)


def _tell(payment: Payment, event: str, title: str, text: str, values: list, staff: tuple[str, ...] = ()) -> None:
    """Tell the farmer (and, for failures, the accounts staff) once the change is saved."""
    events.emit(
        event,
        events.Message(title=title, body=text[0].upper() + text[1:], sms=text, values=values),
        [events.farmer_recipient(payment.farmer, link="/farmer/payments")],
    )
    if staff:
        events.emit(
            event,
            events.Message(
                title=f"{title}: {payment.number}",
                body=f"{payment.farmer.full_name} ({payment.farmer.farmer_code}): {text}",
            ),
            [r for code in staff for r in events.staff_with(code, link=f"/finance/payments/{payment.pk}")],
        )


def _check_amount(farmer: Farmer, amount: Decimal, exclude_payment: int | None = None) -> None:
    available = available_to_pay(farmer, exclude_payment)
    if amount > available:
        raise conflict(
            f"Only ₹{available} can be paid: that is the outstanding balance after other payments in progress.",
            "exceeds_outstanding",
            "amount",
        )


# --------------------------------------------------------------------------- prepare and approve
def prepare(actor, farmer: Farmer, data: dict, client_request_id=None) -> tuple[Payment, bool]:
    if client_request_id:
        existing = Payment.objects.filter(client_request_id=client_request_id).first()
        if existing is not None:
            if existing.created_by_id != actor.pk:
                raise conflict("This request id was already used.", "duplicate_request")
            return existing, False
    try:
        return _prepare(actor, farmer, data, client_request_id), True
    except IntegrityError as exc:
        existing = Payment.objects.filter(client_request_id=client_request_id).first() if client_request_id else None
        if existing is not None:
            return existing, False
        raise conflict("The payment could not be saved because of a conflicting record. Try again.") from exc


@transaction.atomic
def _prepare(actor, farmer: Farmer, data: dict, client_request_id) -> Payment:
    lock_account(farmer)
    farmer = Farmer.objects.select_related("bank_account").get(pk=farmer.pk)
    if farmer.status == FarmerStatus.REJECTED:
        raise conflict("Payments cannot be made to a rejected registration.", field="farmer")
    amount = money(data["amount"])
    if amount <= 0:
        raise error("The amount must be more than zero.", "amount")
    method = data.get("method") or PaymentMethod.BANK_TRANSFER
    bank = getattr(farmer, "bank_account", None)
    if method == PaymentMethod.BANK_TRANSFER and (bank is None or not bank.is_verified):
        raise conflict(
            "The farmer's bank details must be verified before a bank transfer.", "bank_not_verified", "method"
        )
    _check_amount(farmer, amount)
    payment = Payment.objects.create(
        number=next_number("PAY"),
        farmer=farmer,
        season=data.get("season"),
        amount=amount,
        method=method,
        account_holder_name=bank.account_holder_name if bank else "",
        account_last4=bank.account_last4 if bank else "",
        ifsc=bank.ifsc if bank else "",
        bank_name=bank.bank_name if bank else "",
        remarks=(data.get("remarks") or "").strip()[:500],
        client_request_id=client_request_id,
        created_by=actor,
        updated_by=actor,
    )
    _event(payment, "PREPARED", "Payment prepared", actor, payment.remarks, {"amount": str(amount)})
    audit.record(
        AuditAction.PAYMENT_PREPARED,
        actor=actor,
        entity=payment,
        changes={"farmer": farmer.pk, "amount": str(amount), "method": method},
    )
    return payment


def approve(actor, payment: Payment, remarks: str = "") -> Payment:
    with transaction.atomic():
        lock_account(payment.farmer)
        payment = _lock(payment)
        if payment.status != PaymentStatus.PREPARED:
            raise conflict("Only a payment waiting for approval can be approved.")
        ensure_other_person(actor, payment.created_by_id, "payment")
        _check_amount(payment.farmer, payment.amount, exclude_payment=payment.pk)
        payment.status = PaymentStatus.APPROVED
        payment.approved_by = actor
        payment.approved_at = timezone.now()
        payment.updated_by = actor
        payment.save()
        _event(payment, "APPROVED", "Payment approved", actor, remarks)
        audit.record(AuditAction.PAYMENT_APPROVED, actor=actor, entity=payment, changes={"amount": str(payment.amount)})
        _tell(
            payment,
            NotificationEvent.PAYMENT_APPROVED,
            "Payment approved",
            f"payment {payment.number} of Rs {payment.amount} is approved and will be sent to your bank account.",
            [payment.number, str(payment.amount)],
        )
    return payment


@transaction.atomic
def cancel(actor, payment: Payment, reason: str) -> Payment:
    payment = _lock(payment)
    if payment.status not in (PaymentStatus.PREPARED, PaymentStatus.APPROVED):
        raise conflict("Only a payment that has not been paid can be cancelled.")
    reason = require_reason(reason, "cancelling the payment")
    payment.status = PaymentStatus.CANCELLED
    payment.status_reason = reason
    payment.updated_by = actor
    payment.save()
    _event(payment, "CANCELLED", "Payment cancelled", actor, reason)
    audit.record(AuditAction.PAYMENT_CANCELLED, actor=actor, entity=payment, changes={"reason": reason})
    return payment


# --------------------------------------------------------------------------- bank result
def _normalise_reference(value: str) -> str:
    return "".join((value or "").split()).upper()


def _allocate(payment: Payment) -> list[PaymentAllocation]:
    """Settle the farmer's deliveries oldest first; the rest goes to credits not tied to a delivery."""
    credited = OrderedDict(
        (row["delivery_id"], row["total"])
        for row in LedgerEntry.objects.filter(
            farmer=payment.farmer,
            delivery__isnull=False,
            entry_type__in=[EntryType.CANE_CREDIT, EntryType.CANE_CREDIT_REVISION],
        )
        .values("delivery_id")
        .annotate(total=Sum("amount"), first=Min("id"))
        .order_by("first")
    )
    allocated = dict(
        PaymentAllocation.objects.filter(payment__farmer=payment.farmer, is_active=True, delivery__isnull=False)
        .values_list("delivery_id")
        .annotate(total=Sum("amount"))
    )
    remaining = payment.amount
    rows = []
    for delivery_id, total in credited.items():
        if remaining <= 0:
            break
        open_amount = money((total or ZERO) - (allocated.get(delivery_id) or ZERO))
        if open_amount <= 0:
            continue
        share = min(open_amount, remaining)
        rows.append(PaymentAllocation(payment=payment, delivery_id=delivery_id, amount=share))
        remaining -= share
    if remaining > 0:
        rows.append(PaymentAllocation(payment=payment, delivery_id=None, amount=remaining))
    return PaymentAllocation.objects.bulk_create(rows)


def record_paid(actor, payment: Payment, bank_reference: str, paid_on: date, note: str = "") -> Payment:
    reference = _normalise_reference(bank_reference)
    if len(reference) < 4:
        raise error("Enter the bank's transaction reference (UTR) or the cheque number.", "bank_reference")
    if paid_on > timezone.localdate():
        raise error("The payment date cannot be in the future.", "paid_on")
    with transaction.atomic():
        lock_account(payment.farmer)
        payment = _lock(payment)
        if payment.status != PaymentStatus.APPROVED:
            raise conflict("Only an approved payment can be recorded as paid.")
        if Payment.objects.filter(bank_reference=reference).exclude(pk=payment.pk).exists():
            raise conflict(
                f"The bank reference {reference} is already recorded on another payment.",
                "duplicate_reference",
                "bank_reference",
            )
        payment.status = PaymentStatus.PAID
        payment.bank_reference = reference
        payment.paid_on = paid_on
        payment.recorded_by = actor
        payment.recorded_at = timezone.now()
        payment.updated_by = actor
        try:
            with transaction.atomic():
                payment.save()
        except IntegrityError as exc:
            raise conflict(
                f"The bank reference {reference} is already recorded on another payment.",
                "duplicate_reference",
                "bank_reference",
            ) from exc
        post(
            payment.farmer,
            EntryType.PAYMENT,
            -payment.amount,
            key=f"payment:{payment.pk}",
            description=f"Payment {payment.number} ({payment.get_method_display()}, ref {reference})",
            actor=actor,
            season=payment.season,
            payment=payment,
            entry_date=paid_on,
        )
        allocations = _allocate(payment)
        _event(
            payment,
            "PAID",
            "Recorded as paid",
            actor,
            note,
            {"reference": reference, "paid_on": paid_on.isoformat(), "allocations": len(allocations)},
        )
        audit.record(
            AuditAction.PAYMENT_PAID,
            actor=actor,
            entity=payment,
            changes={"reference": reference, "amount": str(payment.amount)},
        )
        _tell(
            payment,
            NotificationEvent.PAYMENT_PAID,
            "Payment made",
            f"payment {payment.number} of Rs {payment.amount} was paid on {paid_on:%d-%m-%Y}, bank reference {reference}.",
            [payment.number, str(payment.amount), f"{paid_on:%d-%m-%Y}", reference],
        )
    return payment


@transaction.atomic
def record_failed(actor, payment: Payment, reason: str) -> Payment:
    payment = _lock(payment)
    if payment.status != PaymentStatus.APPROVED:
        raise conflict("Only an approved payment can be recorded as failed.")
    reason = require_reason(reason, "the failure (for example the bank's return reason)")
    payment.status = PaymentStatus.FAILED
    payment.failure_reason = reason
    payment.recorded_by = actor
    payment.recorded_at = timezone.now()
    payment.updated_by = actor
    payment.save()
    _event(payment, "FAILED", "Payment failed", actor, reason)
    audit.record(AuditAction.PAYMENT_FAILED, actor=actor, entity=payment, changes={"reason": reason})
    _tell(
        payment,
        NotificationEvent.PAYMENT_FAILED,
        "Payment failed",
        f"payment {payment.number} of Rs {payment.amount} could not be completed: {reason[:100]}. "
        "Please check your bank details with the factory office.",
        [payment.number, str(payment.amount), reason[:100]],
        staff=(Perm.FINANCE_PAYMENTS_PREPARE, Perm.FINANCE_PAYMENTS_APPROVE),
    )
    return payment


def reverse(actor, payment: Payment, reason: str) -> Payment:
    """A payment recorded as paid that did not reach the farmer (returned later, or recorded by
    mistake): a reversing ledger line restores the balance and the allocations are released."""
    with transaction.atomic():
        lock_account(payment.farmer)
        payment = _lock(payment)
        if payment.status != PaymentStatus.PAID:
            raise conflict("Only a paid payment can be reversed.")
        reason = require_reason(reason, "reversing the payment")
        ensure_other_person(actor, payment.recorded_by_id, "payment record")
        payment.status = PaymentStatus.REVERSED
        payment.status_reason = reason
        payment.reconciliation_status = ReconciliationStatus.UNRECONCILED
        payment.updated_by = actor
        payment.save()
        post(
            payment.farmer,
            EntryType.PAYMENT_REVERSAL,
            payment.amount,
            key=f"payment:{payment.pk}:reversal",
            description=f"Reversal of payment {payment.number}: {reason}",
            actor=actor,
            season=payment.season,
            payment=payment,
        )
        payment.allocations.filter(is_active=True).update(is_active=False, released_at=timezone.now())
        _event(payment, "REVERSED", "Payment reversed", actor, reason)
        audit.record(
            AuditAction.PAYMENT_REVERSED,
            actor=actor,
            entity=payment,
            changes={"reason": reason, "amount": str(payment.amount)},
        )
    return payment


# --------------------------------------------------------------------------- reconciliation
@transaction.atomic
def reconcile(actor, payment: Payment, statement_amount: Decimal, statement_reference: str, note: str = "") -> Payment:
    payment = _lock(payment)
    if payment.status != PaymentStatus.PAID:
        raise conflict("Only a paid payment can be reconciled.")
    statement_amount = money(statement_amount)
    reference = _normalise_reference(statement_reference)
    matched = statement_amount == payment.amount and (not reference or reference == payment.bank_reference)
    payment.reconciliation_status = ReconciliationStatus.MATCHED if matched else ReconciliationStatus.MISMATCH
    payment.statement_amount = statement_amount
    payment.statement_reference = reference
    payment.reconciliation_note = (note or "").strip()[:500]
    payment.reconciled_by = actor
    payment.reconciled_at = timezone.now()
    payment.updated_by = actor
    payment.save()
    label = "Reconciled with the bank statement" if matched else "Does not match the bank statement"
    _event(
        payment, "RECONCILED", label, actor, note, {"statement_amount": str(statement_amount), "reference": reference}
    )
    audit.record(
        AuditAction.PAYMENT_RECONCILED,
        actor=actor,
        entity=payment,
        changes={"status": payment.reconciliation_status, "statement_amount": str(statement_amount)},
    )
    return payment


RESULT_COLUMNS = ["payment_number", "status", "amount", "bank_reference", "paid_on", "reason"]
SUCCESS = {"PAID", "SUCCESS", "SUCCESSFUL", "CREDITED"}
FAILED = {"FAILED", "RETURNED", "REJECTED"}


def _parse_result_file(uploaded) -> list[dict]:
    raw = uploaded.read()
    if len(raw) > 5 * 1024 * 1024:
        raise error("The file is larger than 5 MB.", "file")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise error("Save the file as CSV (UTF-8).", "file") from exc
    reader = csv.DictReader(io.StringIO(text))
    headers = [(h or "").strip().lower() for h in (reader.fieldnames or [])]
    missing = {"payment_number", "status", "amount"} - set(headers)
    if missing:
        raise error(
            f"The file needs the columns: {', '.join(RESULT_COLUMNS)}. Missing: {', '.join(sorted(missing))}.", "file"
        )
    rows = []
    for row in reader:
        rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in row.items()})
    if not rows:
        raise error("The file has no rows.", "file")
    return rows[:5000]


def _parse_date(value: str) -> date | None:
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    return None


def process_result_file(actor, uploaded, *, commit: bool) -> dict:
    """Match the bank's results to payments. With ``commit=False`` nothing changes; every row says
    what would happen. Rows that do not match exactly are reported, never forced."""
    report = []
    for line, row in enumerate(_parse_result_file(uploaded), start=2):
        number = row.get("payment_number", "").upper()
        status = row.get("status", "").upper()
        payment = Payment.objects.filter(number=number).first()
        try:
            amount = money(row.get("amount", ""))
        except (InvalidOperation, ValueError):
            amount = None
        result = {"line": line, "payment_number": number, "status": status, "action": "", "problem": ""}
        if payment is None:
            result["problem"] = "No payment with this number."
        elif amount is None:
            result["problem"] = "The amount is not a number."
        elif status in SUCCESS:
            if payment.status == PaymentStatus.APPROVED:
                if amount != payment.amount:
                    result["problem"] = f"Amount ₹{amount} differs from the payment (₹{payment.amount})."
                elif not row.get("bank_reference"):
                    result["problem"] = "The bank reference is missing."
                else:
                    paid_on = _parse_date(row.get("paid_on", "")) or timezone.localdate()
                    result["action"] = "Record as paid and reconcile"
                    if commit:
                        try:
                            paid = record_paid(
                                actor, payment, row["bank_reference"], paid_on, "From the bank result file."
                            )
                            reconcile(actor, paid, amount, row["bank_reference"], "From the bank result file.")
                        except ServiceError as exc:
                            result["action"], result["problem"] = "", str(exc.detail)
            elif payment.status == PaymentStatus.PAID:
                result["action"] = "Reconcile" if amount == payment.amount else "Mark as not matching"
                if commit:
                    reconcile(actor, payment, amount, row.get("bank_reference", ""), "From the bank result file.")
            else:
                result["problem"] = f"The payment is {payment.get_status_display().lower()}."
        elif status in FAILED:
            if payment.status == PaymentStatus.APPROVED:
                result["action"] = "Record as failed"
                if commit:
                    record_failed(actor, payment, row.get("reason") or "Returned by the bank.")
            elif payment.status == PaymentStatus.PAID:
                result["problem"] = "Recorded as paid here but failed at the bank: reverse it after checking."
            else:
                result["problem"] = f"The payment is {payment.get_status_display().lower()}."
        else:
            result["problem"] = "Status must be PAID/SUCCESS or FAILED/RETURNED."
        report.append(result)
    return {
        "committed": commit,
        "rows": report,
        "actions": sum(1 for r in report if r["action"] and not r["problem"]),
        "problems": sum(1 for r in report if r["problem"]),
    }


# --------------------------------------------------------------------------- bank file and receipts
def bank_file(actor, payments: list[Payment]) -> tuple[bytes, str, str]:
    """CSV of approved bank transfers for upload to the bank's portal (full account numbers inside:
    the download is logged, and the file must be handled as confidential)."""
    from apps.procurement.services.reports import _safe

    rows = []
    for payment in payments:
        bank = payment.farmer.bank_account
        number = crypto.decrypt(bank.account_number_encrypted)
        rows.append(
            [
                payment.number,
                payment.farmer.farmer_code or "",
                bank.account_holder_name,
                number,
                bank.ifsc,
                bank.bank_name,
                f"{payment.amount:.2f}",
                f"Cane payment {payment.number}",
            ]
        )
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "payment_number",
            "farmer_id",
            "beneficiary_name",
            "account_number",
            "ifsc",
            "bank_name",
            "amount",
            "narration",
        ]
    )
    for row in rows:
        writer.writerow([_safe(v) for v in row])
    now = timezone.now()
    Payment.objects.filter(pk__in=[p.pk for p in payments]).update(bank_file_exported_at=now)
    for payment in payments:
        Payment.objects.filter(pk=payment.pk).update(bank_file_export_count=payment.bank_file_export_count + 1)
        _event(payment, "BANK_FILE", "Included in a bank file", actor)
    audit.record(
        AuditAction.BANK_FILE_EXPORTED,
        actor=actor,
        entity_type="finance.Payment",
        changes={"payments": [p.number for p in payments], "total": str(sum((p.amount for p in payments), ZERO))},
    )
    stamp = now.astimezone(timezone.get_current_timezone()).strftime("%Y%m%d-%H%M")
    return ("\ufeff" + out.getvalue()).encode("utf-8"), f"bank-payments-{stamp}.csv", "text/csv; charset=utf-8"


@transaction.atomic
def print_receipt(actor, payment: Payment) -> Payment:
    payment = _lock(payment)
    if payment.status != PaymentStatus.PAID:
        raise conflict("A receipt is available once the payment is paid.")
    payment.receipt_print_count += 1
    payment.save(update_fields=["receipt_print_count", "updated_at"])
    _event(payment, "RECEIPT", "Receipt printed", actor, details={"copy": payment.receipt_print_count})
    audit.record(
        AuditAction.PAYMENT_RECEIPT_PRINTED, actor=actor, entity=payment, changes={"copy": payment.receipt_print_count}
    )
    return payment
