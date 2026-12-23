import { useState } from 'react'
import { Printer } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  FormField,
  Input,
  Modal,
  PageHeader,
  ReasonDialog,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { printPaymentReceipt, usePayment, usePaymentAction, type PaymentAction } from '../api'
import { PAYMENT_TONES, amountProblem, formatRupees } from '../money'
import type { PaymentDetail } from '../types'

export function PaymentDetailPage() {
  const id = Number(useParams().id)
  const payment = usePayment(id)
  if (payment.isLoading) return <Skeleton className="h-64 w-full" />
  if (payment.isError || !payment.data) return <ErrorState message={ApiError.from(payment.error).message} onRetry={() => payment.refetch()} />
  return <PaymentView p={payment.data} />
}

function PaymentView({ p }: { p: PaymentDetail }) {
  const { hasPermission } = useAuth()
  const me = useCurrentUser()
  const toast = useToast()
  const navigate = useNavigate()
  const action = usePaymentAction(p.id)
  const [dialog, setDialog] = useState<PaymentAction | null>(null)
  const [printing, setPrinting] = useState(false)
  const can = {
    approve: hasPermission(PERMISSIONS.FINANCE_PAYMENTS_APPROVE) && p.status === 'PREPARED' && p.created_by_id !== me.id,
    cancel: hasPermission(PERMISSIONS.FINANCE_PAYMENTS_PREPARE) && (p.status === 'PREPARED' || p.status === 'APPROVED'),
    record: hasPermission(PERMISSIONS.FINANCE_PAYMENTS_RECORD) && p.status === 'APPROVED',
    reverse: hasPermission(PERMISSIONS.FINANCE_PAYMENTS_APPROVE) && p.status === 'PAID' && p.recorded_by_id !== me.id,
    reconcile: hasPermission(PERMISSIONS.FINANCE_RECONCILE) && p.status === 'PAID',
  }
  const run = async (a: PaymentAction, body: object, done: string) => {
    await action.mutateAsync({ action: a, body })
    toast.success(done)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={p.number}
        description={`${p.farmer.full_name} · ${p.method_label}`}
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Payments', to: '/finance/payments' }, { label: p.number }]}
        actions={
          <>
            {can.cancel && (
              <Button variant="ghost" className="text-red-700" onClick={() => setDialog('cancel')}>
                Cancel payment
              </Button>
            )}
            {can.approve && <Button onClick={() => setDialog('approve')}>Approve</Button>}
            {can.record && (
              <>
                <Button variant="outline" onClick={() => setDialog('failed')}>
                  Bank failed it
                </Button>
                <Button onClick={() => setDialog('paid')}>Record as paid</Button>
              </>
            )}
            {can.reconcile && (
              <Button variant="outline" onClick={() => setDialog('reconcile')}>
                Reconcile
              </Button>
            )}
            {can.reverse && (
              <Button variant="ghost" className="text-red-700" onClick={() => setDialog('reverse')}>
                Reverse
              </Button>
            )}
            {p.status === 'PAID' && (
              <Button
                variant="outline"
                icon={<Printer className="size-4" />}
                loading={printing}
                onClick={async () => {
                  setPrinting(true)
                  try {
                    navigate(`/finance/payments/${p.id}/receipt`, { state: { receipt: await printPaymentReceipt(p.id) } })
                  } catch (error) {
                    toast.error('Could not prepare the receipt', ApiError.from(error).message)
                  } finally {
                    setPrinting(false)
                  }
                }}
              >
                {p.receipt_print_count ? 'Reprint receipt' : 'Receipt'}
              </Button>
            )}
          </>
        }
      />
      {p.status === 'PREPARED' && p.created_by_id === me.id && <Alert tone="info">You prepared this payment; someone else must approve it.</Alert>}
      {p.status === 'FAILED' && (
        <Alert tone="danger" title="Failed">
          {p.failure_reason}
        </Alert>
      )}
      {(p.status === 'CANCELLED' || p.status === 'REVERSED') && (
        <Alert tone="warning" title={p.status_label}>
          {p.status_reason}
        </Alert>
      )}
      {p.reconciliation_status === 'MISMATCH' && (
        <Alert tone="danger" title="Does not match the bank statement">
          Statement shows {formatRupees(p.statement_amount)} {p.statement_reference ? `(ref ${p.statement_reference})` : ''}. {p.reconciliation_note}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Payment"
            actions={
              <Badge tone={PAYMENT_TONES[p.status]} dot>
                {p.status_label}
              </Badge>
            }
          />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <F label="Amount" value={<span className="text-xl font-semibold tabular-nums">{formatRupees(p.amount)}</span>} />
              <F
                label="Farmer"
                value={
                  <Link to={`/finance/ledger?farmer=${p.farmer.id}`} className="text-brand-700 hover:underline">
                    {p.farmer.full_name} ({p.farmer.farmer_code})
                  </Link>
                }
              />
              <F
                label="Pay to"
                value={p.method === 'BANK_TRANSFER' ? `${p.account_holder_name}, ${p.bank_name}, A/c ••${p.account_last4}, ${p.ifsc}` : 'Cheque'}
              />
              <F label="Bank reference" value={p.bank_reference ? `${p.bank_reference} · ${formatDate(p.paid_on)}` : '—'} />
              <F label="Prepared" value={`${p.created_by_name}, ${formatDateTime(p.created_at)}`} />
              <F label="Approved" value={p.approved_by_name ? `${p.approved_by_name}, ${formatDateTime(p.approved_at)}` : '—'} />
              <F label="Recorded" value={p.recorded_by_name ? `${p.recorded_by_name}, ${formatDateTime(p.recorded_at)}` : '—'} />
              <F label="Reconciliation" value={`${p.reconciliation_label}${p.reconciled_by_name ? ` · ${p.reconciled_by_name}` : ''}`} />
              {p.remarks && <F label="Remarks" value={p.remarks} />}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="History" />
          <CardBody>
            <ol className="space-y-3">
              {p.events.map((e) => (
                <li key={e.id} className="relative pl-5 text-sm">
                  <span className="absolute top-1.5 left-0 size-2 rounded-full bg-brand-500" aria-hidden="true" />
                  <p className="font-medium text-slate-900">{e.label}</p>
                  <p className="text-xs text-slate-500">
                    {formatDateTime(e.created_at)} · {e.actor_label}
                  </p>
                  {e.remarks && <p className="text-xs text-slate-600">{e.remarks}</p>}
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      </div>

      {p.allocations.length > 0 && (
        <Card>
          <CardHeader title="Settles" description="Deliveries this payment pays for, oldest first." />
          <ul className="divide-y divide-slate-100 text-sm">
            {p.allocations.map((a) => (
              <li key={a.id} className="flex justify-between px-5 py-2.5">
                <span className={a.is_active ? '' : 'text-slate-400 line-through'}>{a.delivery_number || 'Other credits (adjustments)'}</span>
                <span className="tabular-nums">{formatRupees(a.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ReasonDialog
        open={dialog === 'approve'}
        onClose={() => setDialog(null)}
        title="Approve payment"
        description={`${formatRupees(p.amount)} to ${p.farmer.full_name}. It can then be sent to the bank.`}
        confirmLabel="Approve"
        onConfirm={(text) => run('approve', { remarks: text }, 'Payment approved')}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        title="Cancel payment"
        requireText
        tone="danger"
        confirmLabel="Cancel payment"
        onConfirm={(text) => run('cancel', { reason: text }, 'Payment cancelled')}
      />
      <ReasonDialog
        open={dialog === 'failed'}
        onClose={() => setDialog(null)}
        title="Bank could not pay"
        description="Give the bank's return reason. The amount becomes payable again."
        requireText
        tone="danger"
        confirmLabel="Record failure"
        onConfirm={(text) => run('failed', { reason: text }, 'Recorded as failed')}
      />
      <ReasonDialog
        open={dialog === 'reverse'}
        onClose={() => setDialog(null)}
        title="Reverse payment"
        description="For a payment returned after it was recorded as paid, or recorded by mistake. The farmer's balance is restored with a reversal line."
        requireText
        tone="danger"
        confirmLabel="Reverse"
        onConfirm={(text) => run('reverse', { reason: text }, 'Payment reversed')}
      />
      <PaidDialog open={dialog === 'paid'} onClose={() => setDialog(null)} onSubmit={(body) => run('paid', body, 'Recorded as paid')} />
      <ReconcileDialog
        open={dialog === 'reconcile'}
        payment={p}
        onClose={() => setDialog(null)}
        onSubmit={(body) => run('reconcile', body, 'Reconciliation saved')}
      />
    </div>
  )
}

function F({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value}</dd>
    </div>
  )
}

function PaidDialog({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (body: object) => Promise<void> }) {
  const [v, setV] = useState({ bank_reference: '', paid_on: new Date().toISOString().slice(0, 10), note: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose} title="Record as paid" description="From the bank's confirmation.">
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          if (v.bank_reference.trim().length < 4) return setError("Enter the bank's transaction reference (UTR) or the cheque number.")
          setBusy(true)
          setError(null)
          try {
            await onSubmit(v)
            onClose()
          } catch (err) {
            setError(ApiError.from(err).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        <FormField id="paid-ref" label="Bank reference (UTR) or cheque number" required>
          <Input
            id="paid-ref"
            className="font-mono uppercase"
            value={v.bank_reference}
            onChange={(e) => setV({ ...v, bank_reference: e.target.value })}
            data-autofocus
          />
        </FormField>
        <FormField id="paid-on" label="Paid on" required>
          <Input id="paid-on" type="date" value={v.paid_on} onChange={(e) => setV({ ...v, paid_on: e.target.value })} />
        </FormField>
        <FormField id="paid-note" label="Note">
          <Textarea id="paid-note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </FormField>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Record as paid
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function ReconcileDialog({
  open,
  payment,
  onClose,
  onSubmit,
}: {
  open: boolean
  payment: PaymentDetail
  onClose: () => void
  onSubmit: (body: object) => Promise<void>
}) {
  const [v, setV] = useState({ statement_amount: payment.amount, statement_reference: payment.bank_reference ?? '', note: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reconcile with the bank statement"
      description="Enter what the statement shows. A difference is flagged, never adjusted automatically."
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          const problem = amountProblem(v.statement_amount)
          if (problem) return setError(problem)
          setBusy(true)
          setError(null)
          try {
            await onSubmit(v)
            onClose()
          } catch (err) {
            setError(ApiError.from(err).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        <FormField id="rec-amount" label="Amount on the statement (₹)" required>
          <Input id="rec-amount" inputMode="decimal" value={v.statement_amount} onChange={(e) => setV({ ...v, statement_amount: e.target.value })} />
        </FormField>
        <FormField id="rec-ref" label="Reference on the statement">
          <Input
            id="rec-ref"
            className="font-mono uppercase"
            value={v.statement_reference}
            onChange={(e) => setV({ ...v, statement_reference: e.target.value })}
          />
        </FormField>
        <FormField id="rec-note" label="Note">
          <Textarea id="rec-note" rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </FormField>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}
