import { ArrowRight } from 'lucide-react'
import { formatDate } from '@/lib/format'
import { CHANGE_FIELD_LABELS } from '../constants'
import type { ChangeRequest } from '../types'

const RELATION = { FATHER: 'Son/daughter of', HUSBAND: 'Wife of' } as Record<string, string>
const GENDER = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other', '': 'Not given' } as Record<string, string>

function show(key: string, value: string | number | null | undefined, villages: Record<string, string>): string {
  if (value === null || value === undefined || value === '') return key === 'gender' ? 'Not given' : '—'
  if (key === 'village') return villages[String(value)] ?? `Village #${value}`
  if (key === 'relation_type') return RELATION[String(value)] ?? String(value)
  if (key === 'gender') return GENDER[String(value)] ?? String(value)
  if (key === 'date_of_birth') return formatDate(String(value))
  return String(value)
}

/** Each requested change as "current → new"; bank details show only the last four digits. */
export function ChangeSummary({ request }: { request: ChangeRequest }) {
  const rows = Object.entries(request.changes)
  const bank = request.bank_details
  const oldBank = request.current.bank
  return (
    <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
      {rows.map(([key, value]) => (
        <div key={key} className="grid gap-1 px-3 py-2 sm:grid-cols-[11rem_1fr]">
          <dt className="text-slate-500">{CHANGE_FIELD_LABELS[key] ?? key}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 line-through decoration-slate-300">
              {show(key, request.current[key as keyof typeof request.current] as string, request.village_names)}
            </span>
            <ArrowRight className="size-3.5 text-slate-400" aria-label="changes to" />
            <span className="font-medium text-slate-900">{show(key, value, request.village_names)}</span>
          </dd>
        </div>
      ))}
      {bank.last4 && (
        <div className="grid gap-1 px-3 py-2 sm:grid-cols-[11rem_1fr]">
          <dt className="text-slate-500">Bank account</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 line-through decoration-slate-300">
              {oldBank ? `${oldBank.bank_name} ····${oldBank.last4} (${oldBank.ifsc})` : 'None'}
            </span>
            <ArrowRight className="size-3.5 text-slate-400" aria-label="changes to" />
            <span className="font-medium text-slate-900">
              {bank.account_holder_name}, {bank.bank_name}
              {bank.branch_name ? `, ${bank.branch_name}` : ''} ····{bank.last4} ({bank.ifsc})
            </span>
          </dd>
        </div>
      )}
    </dl>
  )
}
