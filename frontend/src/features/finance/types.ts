import type { Decimal, FarmerRef, VarietyRef } from '@/features/land/types'
import type { SeasonSummary } from '@/features/seasons/types'

export type RateStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'
export type EntryStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'REVERSED'
export type EntryKind = 'advance' | 'deduction' | 'adjustment'
export type PaymentStatus = 'PREPARED' | 'APPROVED' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REVERSED'
export type PaymentMethod = 'BANK_TRANSFER' | 'CHEQUE'
export type CalcState = 'READY' | 'REVISION' | 'POSTED' | 'RATE_MISSING'

export interface CaneRate {
  id: number
  season: SeasonSummary
  variety: VarietyRef | null
  rate_per_tonne: Decimal
  effective_from: string
  policy_reference: string
  remarks: string
  status: RateStatus
  status_label: string
  created_by_id: number
  created_by_name: string
  created_at: string
  submitted_by_id: number | null
  submitted_by_name: string
  submitted_at: string | null
  decided_by_name: string
  decided_at: string | null
  decision_remarks: string
}

export interface RateInput {
  season: number
  variety: number | null
  rate_per_tonne: string
  effective_from: string
  policy_reference: string
  remarks: string
}

export interface CalculationRow {
  delivery: { id: number; delivery_number: string; variety_code: string; accepted_weight_kg: Decimal }
  farmer: FarmerRef
  pricing_date: string | null
  quantity_kg: Decimal
  rate_per_tonne: Decimal | null
  rate_id: number | null
  amount: Decimal | null
  posted: Decimal
  difference: Decimal | null
  state: CalcState
}

export interface Calculation {
  counts: Record<CalcState, number>
  to_post: Decimal
  rows: CalculationRow[]
  truncated: boolean
}

export interface DeductionCategory {
  id: number
  code: string
  name: string
  description: string
  is_active: boolean
}

export interface FinanceEntry {
  id: number
  number: string
  farmer: FarmerRef
  season: SeasonSummary | null
  amount: Decimal
  reference: string
  reason: string
  status: EntryStatus
  status_label: string
  created_by_id: number
  created_by_name: string
  created_at: string
  decided_by_name: string
  decided_at: string | null
  decision_remarks: string
  reversed_by_name: string
  reversed_at: string | null
  reversal_reason: string
  // advance
  advance_date?: string
  recovery?: { recovered: Decimal; remaining: Decimal; state: 'RECOVERED' | 'PARTIAL' | 'NOT_RECOVERED' } | null
  // deduction
  category?: DeductionCategory
  // deduction / adjustment
  delivery?: number | null
  delivery_number?: string
  // adjustment
  direction?: 'CREDIT' | 'DEBIT'
  direction_label?: string
}

export interface EntryInput {
  farmer: number
  season?: number | null
  amount: string
  reference: string
  reason: string
  advance_date?: string | null
  category?: number | null
  delivery?: number | null
  direction?: 'CREDIT' | 'DEBIT'
}

export interface PaymentListItem {
  id: number
  number: string
  farmer: FarmerRef
  season: SeasonSummary | null
  amount: Decimal
  method: PaymentMethod
  method_label: string
  status: PaymentStatus
  status_label: string
  bank_reference: string | null
  paid_on: string | null
  reconciliation_status: 'UNRECONCILED' | 'MATCHED' | 'MISMATCH'
  reconciliation_label: string
  account_last4: string
  ifsc: string
  bank_name: string
  bank_file_exported_at: string | null
  bank_file_export_count: number
  created_by_id: number
  created_by_name: string
  created_at: string
  approved_by_name: string
  approved_at: string | null
}

export interface PaymentDetail extends PaymentListItem {
  account_holder_name: string
  remarks: string
  failure_reason: string
  status_reason: string
  recorded_by_id: number | null
  recorded_by_name: string
  recorded_at: string | null
  statement_amount: Decimal | null
  statement_reference: string
  reconciliation_note: string
  reconciled_by_name: string
  reconciled_at: string | null
  receipt_print_count: number
  events: { id: number; event: string; label: string; actor_label: string; remarks: string; details: Record<string, unknown>; created_at: string }[]
  allocations: { id: number; delivery: number | null; delivery_number: string; amount: Decimal; is_active: boolean; released_at: string | null }[]
}

export interface LedgerLine {
  id: number
  entry_date: string
  entry_type: string
  entry_type_label: string
  description: string
  amount: Decimal
  running_balance: Decimal | null
  season: SeasonSummary | null
  delivery_number: string
  quantity_kg: Decimal | null
  rate_per_tonne: Decimal | null
  payment?: number | null
  payment_number: string
  posted_by_name?: string
  posted_at: string
}

export interface Statement {
  accepted_kg: Decimal
  accepted_deliveries: number
  cane_amount: Decimal
  adjustments: Decimal
  advances: Decimal
  deductions: Decimal
  payments: Decimal
  balance: Decimal
  in_payment: Decimal
  not_yet_priced: number
  advance_remaining: Decimal
  available_to_pay?: Decimal
  rates: { id: number; season: string; variety: string; rate_per_tonne: Decimal; effective_from: string }[]
}

export interface OutstandingRow {
  id: number
  farmer_code: string | null
  full_name: string
  mobile: string
  village_name: string
  status: string
  balance: Decimal
  in_payment: Decimal
}

export interface FinanceSummary {
  totals: Record<'cane' | 'advances' | 'deductions' | 'adjustments' | 'payments', Decimal>
  payable: { farmers: number; amount: Decimal }
  farmers_owing: { farmers: number; amount: Decimal }
  to_price: { ready: number; revision: number; rate_missing: number }
  approvals: { rates: number; advances: number; deductions: number; adjustments: number; payments: number }
  payments: { approved_waiting_bank: number; failed: number; unreconciled: number; mismatched: number }
  credits_this_month: Decimal
  paid_this_month: Decimal
}

export interface ResultFileReport {
  committed: boolean
  rows: { line: number; payment_number: string; status: string; action: string; problem: string }[]
  actions: number
  problems: number
}

export interface PaymentReceipt {
  factory_name: string
  copy_number?: number
  printed_at?: string
  printed_by?: string
  balance_after?: Decimal
  payment: PaymentDetail
}
