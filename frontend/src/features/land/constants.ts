import type { BadgeTone } from '@/components/ui'
import type { CropStatus, IrrigationType } from './types'

export const CROP_STATUS_LABELS: Record<CropStatus, string> = {
  REGISTERED: 'Registered',
  HARVESTING: 'Harvesting',
  HARVESTED: 'Harvested',
  CANCELLED: 'Cancelled',
}

export const CROP_STATUS_TONES: Record<CropStatus, BadgeTone> = {
  REGISTERED: 'info',
  HARVESTING: 'warning',
  HARVESTED: 'success',
  CANCELLED: 'neutral',
}

export const IRRIGATION_LABELS: Record<IrrigationType, string> = {
  CANAL: 'Canal',
  TUBE_WELL: 'Tube well / borewell',
  OPEN_WELL: 'Open well',
  RIVER: 'River / lift irrigation',
  RAINFED: 'Rain-fed',
  OTHER: 'Other',
}

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 })
const hectares = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "2.5000" + Acre → "2.5 acre". Units are written in lower case after a number. */
export function formatArea(value: string | number | null | undefined, unitName?: string): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return '—'
  return unitName ? `${number.format(n)} ${unitName.toLowerCase()}` : number.format(n)
}

export function formatHectares(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  return Number.isNaN(n) ? '—' : `${hectares.format(n)} ha`
}

/** Land area as entered, with hectares alongside when the unit is not hectares. */
export function describeArea(area: string, unitName: string, areaHectares: string | null): string {
  const entered = formatArea(area, unitName)
  if (unitName.toLowerCase() === 'hectare' || areaHectares === null) return entered
  return `${entered} (${formatHectares(areaHectares)})`
}
