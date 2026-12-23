import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { Alert, Button, Skeleton } from '@/components/ui'
import { BrandMark } from '@/components/layout/Brand'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { fetchOwnReceipt } from '../api'
import { formatRupees } from '../money'
import type { PaymentReceipt } from '../types'

/** Staff receipt: the data comes from the counted print request made on the payment page. */
export function PaymentReceiptPage() {
  const id = useParams().id
  const receipt = (useLocation().state as { receipt?: PaymentReceipt } | null)?.receipt
  useEffect(() => {
    if (!receipt) return
    const t = window.setTimeout(() => window.print(), 300)
    return () => window.clearTimeout(t)
  }, [receipt])
  if (!receipt) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <Alert tone="info" title="Print from the payment page">
          Each printed copy is counted. Open the payment and choose Receipt.
        </Alert>
        <Link to={`/finance/payments/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
          Back to the payment
        </Link>
      </div>
    )
  }
  return <ReceiptView receipt={receipt} back={`/finance/payments/${id}`} />
}

/** Farmer's own receipt (read-only; fetched for the signed-in farmer only). */
export function OwnReceiptPage() {
  const id = Number(useParams().id)
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetchOwnReceipt(id).then(setReceipt, (err) => setError(ApiError.from(err).message))
  }, [id])
  if (error) return <Alert tone="danger">{error}</Alert>
  if (!receipt) return <Skeleton className="h-64 w-full" />
  return <ReceiptView receipt={receipt} back="/farmer/payments" />
}

function ReceiptView({ receipt, back }: { receipt: PaymentReceipt; back: string }) {
  const p = receipt.payment
  const rows: [string, string][] = [
    ['Receipt for payment', p.number],
    ['Farmer ID', p.farmer.farmer_code ?? p.farmer.application_ref],
    ['Farmer', p.farmer.full_name],
    ['Village', p.farmer.village_name],
    ['Amount paid', formatRupees(p.amount)],
    ['Method', p.method_label],
    ...(p.method === 'BANK_TRANSFER' ? ([['Credited to', `${p.bank_name}, A/c ••${p.account_last4}, ${p.ifsc}`]] as [string, string][]) : []),
    ['Bank reference', p.bank_reference ?? '—'],
    ['Paid on', formatDate(p.paid_on)],
    ...(receipt.balance_after ? ([['Balance still due', formatRupees(receipt.balance_after)]] as [string, string][]) : []),
  ]
  return (
    <div className="mx-auto max-w-md">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <Link to={back} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      <article className="receipt rounded-card border border-slate-300 bg-white p-6 text-slate-900 print:border-0 print:p-0" aria-label="Payment receipt">
        <header className="flex items-start justify-between gap-4 border-b border-dashed border-slate-300 pb-4">
          <div className="flex items-center gap-3">
            <BrandMark className="size-10 print:hidden" />
            <div>
              <p className="text-base font-semibold">{receipt.factory_name || 'SugarCane Connect'}</p>
              <p className="text-xs text-slate-600">Cane payment receipt</p>
            </div>
          </div>
          {receipt.copy_number !== undefined && (
            <p className="rounded border border-slate-400 px-2 py-1 text-xs font-semibold tracking-wide uppercase">
              {receipt.copy_number === 1 ? 'Original' : `Duplicate copy ${receipt.copy_number}`}
            </p>
          )}
        </header>
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className={`flex justify-between gap-4 py-1.5 ${label === 'Amount paid' ? 'text-base font-bold' : ''}`}>
              <dt className="text-slate-600">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {p.allocations.some((a) => a.is_active) && (
          <div className="mt-3 text-xs">
            <p className="font-semibold text-slate-700">For deliveries</p>
            <ul className="mt-1 space-y-0.5">
              {p.allocations
                .filter((a) => a.is_active)
                .map((a) => (
                  <li key={a.id} className="flex justify-between">
                    <span>{a.delivery_number || 'Other credits'}</span>
                    <span className="tabular-nums">{formatRupees(a.amount)}</span>
                  </li>
                ))}
            </ul>
          </div>
        )}
        {receipt.printed_at && (
          <footer className="mt-4 border-t border-dashed border-slate-300 pt-3 text-xs text-slate-600">
            Printed {formatDateTime(receipt.printed_at)} by {receipt.printed_by}
          </footer>
        )}
      </article>
    </div>
  )
}
