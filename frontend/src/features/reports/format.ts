import { formatRupees } from '@/features/finance/money'
import { formatDate } from '@/lib/format'
import type { Cell, ColumnKind } from './types'

const count = new Intl.NumberFormat('en-IN')
const qtl = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Display text for one report value. Decimal values arrive as exact strings and are only formatted. */
export function formatCell(value: Cell | undefined, kind: ColumnKind | 'date'): string {
  if (value === null || value === undefined || value === '') return '—'
  switch (kind) {
    case 'money':
      return formatRupees(value)
    case 'qtl':
      return qtl.format(Number(value))
    case 'int':
      return count.format(Number(value))
    case 'date':
      return formatDate(String(value))
    default:
      return String(value)
  }
}

export const isNumeric = (kind: ColumnKind | 'date') => kind === 'money' || kind === 'qtl' || kind === 'int'

/** Query parameters for the API: only the filters this report accepts, never empty ones. */
export function reportParams(allowed: string[], values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(allowed.filter((k) => values[k]).map((k) => [k, values[k]]))
}
