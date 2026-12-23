import type { BadgeTone } from '@/components/ui'
import type { DeliveryStatus, VehicleType, WeighmentStatus } from './types'

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  REGISTERED: 'Registered',
  ARRIVED: 'Arrived at factory',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
}

export const DELIVERY_STATUS_TONES: Record<DeliveryStatus, BadgeTone> = {
  REGISTERED: 'info',
  ARRIVED: 'warning',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
}

export const WEIGHMENT_LABELS: Record<WeighmentStatus, string> = {
  PENDING: 'Awaiting weighment',
  IN_PROGRESS: 'Weighment in progress',
  COMPLETED: 'Weighed',
  NOT_REQUIRED: 'Not weighed',
}

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  TRUCK: 'Truck',
  TRACTOR_TROLLEY: 'Tractor with trolley',
  BULLOCK_CART: 'Bullock cart',
  OTHER: 'Other',
}

const quintals = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Weights are stored in kilograms; cane is usually spoken of in quintals (100 kg). */
export function formatQuintals(kg: string | number | null | undefined): string {
  if (kg === null || kg === undefined || kg === '') return '—'
  const n = Number(kg)
  return Number.isNaN(n) ? '—' : `${quintals.format(n / 100)} qtl`
}

export function formatTonnes(kg: string | number | null | undefined): string {
  if (kg === null || kg === undefined || kg === '') return '—'
  const n = Number(kg)
  return Number.isNaN(n) ? '—' : `${quintals.format(n / 1000)} t`
}

/** 'br 22 ab-1234' → 'BR22AB1234', the form vehicle numbers are stored in. */
export function normalizeRegistration(value: string): string {
  return value.toUpperCase().replace(/[\s.\-/]/g, '')
}

/** Shows BR22AB1234 as "BR 22 AB 1234" when it follows the usual pattern. */
export function displayRegistration(value: string): string {
  const match = value.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/)
  if (!match) return value
  return [match[1], match[2], match[3], match[4]].filter(Boolean).join(' ')
}

/** A fresh id for one form submission, so a double tap or a retry cannot create two deliveries. */
export function newRequestId(): string {
  const c: Crypto = globalThis.crypto
  // randomUUID needs a secure context (HTTPS or localhost); fall back to getRandomValues elsewhere.
  if (typeof c.randomUUID === 'function') return c.randomUUID()
  const bytes = c.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
