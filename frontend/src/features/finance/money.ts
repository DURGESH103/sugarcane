import type { BadgeTone } from '@/components/ui'
import type { CalcState, EntryStatus, PaymentStatus, RateStatus } from './types'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "₹55,896.00". Amounts arrive as exact decimal strings and are only formatted here, never added up. */
export function formatRupees(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  return Number.isNaN(n) ? '—' : inr.format(n)
}

/** A ledger amount with its sign spelled out for screen readers and print: "+ ₹500.00" / "− ₹200.00". */
export function signedRupees(value: string | number): string {
  const n = Number(value)
  if (n === 0) return formatRupees(0)
  return `${n > 0 ? '+' : '−'} ${inr.format(Math.abs(n))}`
}

/** Valid money input: positive, at most two decimals (paise). Returns a message or null. */
export function amountProblem(value: string, max?: string | number | null): string | null {
  const text = value.trim().replace(/,/g, '')
  if (!text) return 'Enter the amount.'
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) return 'Enter rupees with at most two decimals, for example 1250.50.'
  if (Number(text) <= 0) return 'The amount must be more than zero.'
  if (max !== undefined && max !== null && compareMoney(text, String(max)) > 0) return `The amount is more than ${formatRupees(max)} available.`
  return null
}

/** Compares two decimal amounts exactly (in paise), without floating-point error. */
export function compareMoney(a: string, b: string): number {
  return Math.sign(toPaise(a) - toPaise(b))
}

export function toPaise(value: string): number {
  const [whole, fraction = ''] = value.trim().replace(/,/g, '').replace(/^-/, '').split('.')
  const paise = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return value.trim().startsWith('-') ? -paise : paise
}

export const RATE_TONES: Record<RateStatus, BadgeTone> = { DRAFT: 'neutral', PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger', WITHDRAWN: 'neutral' }
export const ENTRY_TONES: Record<EntryStatus, BadgeTone> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  REVERSED: 'neutral',
}
export const PAYMENT_TONES: Record<PaymentStatus, BadgeTone> = {
  PREPARED: 'warning',
  APPROVED: 'info',
  PAID: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  REVERSED: 'neutral',
}
export const CALC_LABELS: Record<CalcState, string> = { READY: 'Ready to post', REVISION: 'Needs revision', POSTED: 'Posted', RATE_MISSING: 'No approved rate' }
export const CALC_TONES: Record<CalcState, BadgeTone> = { READY: 'info', REVISION: 'warning', POSTED: 'success', RATE_MISSING: 'danger' }
