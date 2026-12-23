import type { BadgeTone } from '@/components/ui'
import type { CalibrationState, ConnectionState, ConnectionType, CorrectionStatus, LiveReading, WeighmentStatus } from './types'

export const CONNECTION_TYPE_LABELS: Record<ConnectionType, string> = {
  SERIAL: 'RS232 serial',
  USB_SERIAL: 'USB-to-serial',
  TCP: 'TCP/IP (network)',
  MANUFACTURER_API: 'Manufacturer API',
  SIMULATOR: 'Simulator (testing only)',
}

export const CONNECTION_LABELS: Record<ConnectionState, string> = {
  ONLINE: 'Online',
  OFFLINE: 'Offline',
  ERROR: 'Connection problem',
  NEVER: 'Agent never connected',
}

export const CONNECTION_TONES: Record<ConnectionState, BadgeTone> = { ONLINE: 'success', OFFLINE: 'danger', ERROR: 'warning', NEVER: 'neutral' }

export const CALIBRATION_LABELS: Record<CalibrationState, string> = {
  VALID: 'Calibration valid',
  EXPIRING: 'Calibration due soon',
  EXPIRED: 'Calibration expired',
  NONE: 'No calibration recorded',
}

export const CALIBRATION_TONES: Record<CalibrationState, BadgeTone> = { VALID: 'success', EXPIRING: 'warning', EXPIRED: 'danger', NONE: 'neutral' }

export const WEIGHMENT_STATUS_LABELS: Record<WeighmentStatus, string> = { IN_PROGRESS: 'In progress', COMPLETED: 'Completed', VOIDED: 'Voided' }
export const WEIGHMENT_STATUS_TONES: Record<WeighmentStatus, BadgeTone> = { IN_PROGRESS: 'warning', COMPLETED: 'success', VOIDED: 'neutral' }

export const CORRECTION_TONES: Record<CorrectionStatus, BadgeTone> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'neutral' }

const kg = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })
const qtl = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "24,560 kg" — weighbridge weights are read in kilograms. */
export function formatKg(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  return Number.isNaN(n) ? '—' : `${kg.format(n)} kg`
}

export function kgToQuintals(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  return Number.isNaN(n) ? '—' : `${qtl.format(n / 100)} qtl`
}

/** Net = gross − tare, in kilograms, without floating-point surprises (grams as integers). */
export function netKg(gross: string | number, tare: string | number): number {
  return (Math.round(Number(gross) * 1000) - Math.round(Number(tare) * 1000)) / 1000
}

/** Checks a manually typed weight before it is sent. Returns a message, or null when it is acceptable. */
export function manualWeightProblem(value: string, limits: { capacity_kg: string; min_weight_kg: string }, grossKg?: string | null): string | null {
  const text = value.trim()
  if (!text) return 'Enter the weight in kilograms.'
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(text)) return 'Enter a number of kilograms, for example 24560.'
  const n = Number(text)
  if (n <= 0) return 'The weight must be more than zero.'
  if (n > Number(limits.capacity_kg)) return `The weight is above the weighbridge capacity (${formatKg(limits.capacity_kg)}).`
  if (n < Number(limits.min_weight_kg)) return `The weight is below the weighbridge minimum (${formatKg(limits.min_weight_kg)}).`
  if (grossKg != null && n >= Number(grossKg)) return `The tare must be less than the gross (${formatKg(grossKg)}).`
  return null
}

export const DESK_DEVICE_KEY = 'sc.weighbridge.device'

/** Whether the live weight can be captured right now: agent online, reading valid and stable. */
export function capturable(live: LiveReading | undefined): boolean {
  return !!live && live.connection === 'ONLINE' && !!live.reading && live.reading.is_valid && live.reading.is_stable
}
