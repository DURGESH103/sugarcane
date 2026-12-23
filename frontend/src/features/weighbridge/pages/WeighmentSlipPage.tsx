import { useEffect } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { Alert, Button } from '@/components/ui'
import { BrandMark } from '@/components/layout/Brand'
import { displayRegistration } from '@/features/procurement/constants'
import { formatDateTime } from '@/lib/format'
import { formatKg, kgToQuintals } from '../constants'
import type { Slip } from '../types'

/** Digital weighment slip. The print was counted when it was requested from the weighment page. */
export function WeighmentSlipPage() {
  const id = useParams().id
  const slip = (useLocation().state as { slip?: Slip } | null)?.slip

  useEffect(() => {
    if (!slip) return
    const t = window.setTimeout(() => window.print(), 300)
    return () => window.clearTimeout(t)
  }, [slip])

  if (!slip) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <Alert tone="info" title="Print from the weighment page">
          Each printed copy is counted. Open the weighment and choose Print slip.
        </Alert>
        <Link to={`/weighbridge/records/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
          Back to the weighment
        </Link>
      </div>
    )
  }

  const w = slip.weighment
  const manual = w.gross_source === 'MANUAL' || w.tare_source === 'MANUAL'
  const rows: [string, string][] = [
    ['Slip number', w.slip_number],
    ['Delivery ID', w.delivery.delivery_number],
    ['Season', w.season.name],
    ['Farmer ID', w.farmer.farmer_code ?? w.farmer.application_ref],
    ['Farmer', w.farmer.full_name],
    ['Village', w.farmer.village_name],
    ['Vehicle', displayRegistration(w.vehicle_number)],
    ['Cane variety', w.delivery.variety_code],
    ['Weighbridge', w.gross_device?.code ?? '—'],
    ['Gross weight', `${formatKg(w.effective_gross_kg)} · ${formatDateTime(w.gross_at)}`],
    ['Tare weight', `${formatKg(w.effective_tare_kg)} · ${formatDateTime(w.tare_at)}`],
    ['Net weight', `${formatKg(w.net_kg)} (${kgToQuintals(w.net_kg)})`],
    ['Operator', w.gross_operator_name === w.tare_operator_name ? w.gross_operator_name : `${w.gross_operator_name} / ${w.tare_operator_name}`],
    ['Confirmed', formatDateTime(w.confirmed_at)],
  ]

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to={`/weighbridge/records/${w.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <article className="receipt rounded-card border border-slate-300 bg-white p-6 text-slate-900 print:border-0 print:p-0" aria-label="Weighment slip">
        <header className="flex items-start justify-between gap-4 border-b border-dashed border-slate-300 pb-4">
          <div className="flex items-center gap-3">
            <BrandMark className="size-10 print:hidden" />
            <div>
              <p className="text-base font-semibold">{slip.factory_name || 'SugarCane Connect'}</p>
              <p className="text-xs text-slate-600">Weighment slip</p>
            </div>
          </div>
          <p className="rounded border border-slate-400 px-2 py-1 text-xs font-semibold tracking-wide uppercase">
            {slip.copy_number === 1 ? 'Original' : `Duplicate copy ${slip.copy_number}`}
          </p>
        </header>
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className={`flex justify-between gap-4 py-1.5 ${label === 'Net weight' ? 'text-base font-bold' : ''}`}>
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {(manual || w.is_corrected) && (
          <p className="mt-3 rounded border border-slate-300 px-2 py-1 text-xs">
            {manual && 'Includes a manually entered weight. '}
            {w.is_corrected && 'Includes an approved weight correction.'}
          </p>
        )}
        <footer className="mt-4 border-t border-dashed border-slate-300 pt-3 text-xs text-slate-600">
          <p>
            Printed {formatDateTime(slip.printed_at)} by {slip.printed_by}
          </p>
          <p className="mt-6 flex justify-between">
            <span>Driver signature</span>
            <span>Weighbridge operator</span>
          </p>
        </footer>
      </article>
    </div>
  )
}
