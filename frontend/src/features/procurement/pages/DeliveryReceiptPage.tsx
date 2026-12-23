import { useEffect } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { Alert, Button } from '@/components/ui'
import { BrandMark } from '@/components/layout/Brand'
import { formatDate, formatDateTime } from '@/lib/format'
import { displayRegistration, formatQuintals } from '../constants'
import type { Receipt } from '../types'

/**
 * Printable delivery receipt. The data comes from the print request made on the delivery page,
 * which also counted the copy, so a refresh here does not silently produce an uncounted reprint.
 */
export function DeliveryReceiptPage() {
  const id = useParams().id
  const receipt = (useLocation().state as { receipt?: Receipt } | null)?.receipt

  useEffect(() => {
    if (!receipt) return
    const t = window.setTimeout(() => window.print(), 300)
    return () => window.clearTimeout(t)
  }, [receipt])

  if (!receipt) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <Alert tone="info" title="Print from the delivery page">
          Each printed copy is counted. Open the delivery and choose Print receipt.
        </Alert>
        <Link to={`/deliveries/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
          Back to the delivery
        </Link>
      </div>
    )
  }

  const d = receipt.delivery
  const rows: [string, string][] = [
    ['Delivery ID', d.delivery_number],
    ['Season', d.season.name],
    ['Date', formatDate(d.delivery_date)],
    ['Arrival time', d.arrived_at ? formatDateTime(d.arrived_at) : 'Not arrived yet'],
    ['Farmer ID', d.farmer.farmer_code ?? d.farmer.application_ref],
    ['Farmer', d.farmer.full_name],
    ['Village', d.farmer.village_name],
    ['Crop registration', d.crop?.registration_number ?? 'Not registered'],
    ['Cane variety', d.variety.code],
    ['Vehicle', d.vehicle ? displayRegistration(d.vehicle.registration_number) : 'Not assigned'],
    ['Transporter', d.transporter?.name ?? '—'],
    ['Driver', d.driver_name || '—'],
    ['Slip number', d.slip_number || '—'],
    ['Status', d.status_label],
    ['Weighment', d.weighment_status_label],
    ['Accepted weight', d.accepted_weight_kg ? formatQuintals(d.accepted_weight_kg) : 'Recorded at the weighbridge'],
  ]

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to={`/deliveries/${d.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <article className="receipt rounded-card border border-slate-300 bg-white p-6 text-slate-900 print:border-0 print:p-0" aria-label="Delivery receipt">
        <header className="flex items-start justify-between gap-4 border-b border-dashed border-slate-300 pb-4">
          <div className="flex items-center gap-3">
            <BrandMark className="size-10 print:hidden" />
            <div>
              <p className="text-base font-semibold">{receipt.factory_name || 'SugarCane Connect'}</p>
              <p className="text-xs text-slate-600">Cane delivery receipt</p>
            </div>
          </div>
          <p className="rounded border border-slate-400 px-2 py-1 text-xs font-semibold tracking-wide uppercase">
            {receipt.copy_number === 1 ? 'Original' : `Duplicate copy ${receipt.copy_number}`}
          </p>
        </header>
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-1.5">
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <footer className="mt-4 border-t border-dashed border-slate-300 pt-3 text-xs text-slate-600">
          <p>
            Printed {formatDateTime(receipt.printed_at)} by {receipt.printed_by}
          </p>
          <p className="mt-6 flex justify-between">
            <span>Farmer / driver signature</span>
            <span>Gate staff signature</span>
          </p>
        </footer>
      </article>
    </div>
  )
}
