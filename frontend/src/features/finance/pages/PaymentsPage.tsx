import { useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Textarea,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useFarmer } from '@/features/farmers/api'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import { toPicked, type PickedFarmer } from '@/features/farmers/picked'
import { saveBlob } from '@/features/farmers/api'
import { newRequestId } from '@/features/procurement/constants'
import { ApiError, http } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { usePayments, usePreparePayment, useStatement } from '../api'
import { PAYMENT_TONES, amountProblem, formatRupees } from '../money'
import type { PaymentListItem } from '../types'

const KEYS = ['search', 'status', 'method', 'farmer', 'reconciliation_status'] as const
const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'PREPARED', label: 'To approve' },
  { value: 'APPROVED', label: 'Waiting for the bank' },
  { value: 'PAID', label: 'Paid' },
  { value: 'FAILED', label: 'Failed' },
] as const

export function PaymentsPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const f = useUrlFilters(KEYS)
  const list = usePayments({ ...f.query, page: f.page, page_size: 20 })
  const [preparing, setPreparing] = useState(params.get('prepare') === '1')
  const [selected, setSelected] = useState<number[]>([])
  const [exporting, setExporting] = useState(false)
  const canRecord = hasPermission(PERMISSIONS.FINANCE_PAYMENTS_RECORD)
  const exportable = (p: PaymentListItem) => p.status === 'APPROVED' && p.method === 'BANK_TRANSFER'

  const exportBankFile = async () => {
    setExporting(true)
    try {
      const response = await http.post<Blob>('/finance/payments/bank-file/', { payments: selected }, { responseType: 'blob' })
      saveBlob(response.data, `bank-payments-${new Date().toISOString().slice(0, 10)}.csv`)
      toast.success('Bank file downloaded', 'It contains full account numbers: upload it to the bank and delete the copy.')
      setSelected([])
      void list.refetch()
    } catch (error) {
      toast.error('Could not create the bank file', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  const columns: Column<PaymentListItem>[] = [
    ...(canRecord && f.values.status === 'APPROVED'
      ? [
          {
            key: 'pick',
            header: <span className="sr-only">Select</span>,
            cell: (p: PaymentListItem) =>
              exportable(p) ? (
                <input
                  type="checkbox"
                  className="size-4 accent-brand-700"
                  aria-label={`Select ${p.number}`}
                  checked={selected.includes(p.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                />
              ) : null,
          },
        ]
      : []),
    {
      key: 'number',
      header: 'Payment',
      cell: (p) => (
        <div>
          <Link
            to={`/finance/payments/${p.id}`}
            className="font-mono text-sm font-medium text-slate-900 hover:text-brand-700"
            onClick={(e) => e.stopPropagation()}
          >
            {p.number}
          </Link>
          <p className="text-xs text-slate-500">
            {p.method_label}
            {p.account_last4 ? ` · A/c ••${p.account_last4}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (p) => (
        <span>
          {p.farmer.full_name}
          <span className="block text-xs text-slate-500">{p.farmer.farmer_code}</span>
        </span>
      ),
    },
    { key: 'amount', header: 'Amount', className: 'text-right tabular-nums font-semibold', headerClassName: 'text-right', cell: (p) => formatRupees(p.amount) },
    {
      key: 'status',
      header: 'Status',
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={PAYMENT_TONES[p.status]} dot>
            {p.status_label}
          </Badge>
          {p.status === 'PAID' && (
            <Badge tone={p.reconciliation_status === 'MATCHED' ? 'success' : p.reconciliation_status === 'MISMATCH' ? 'danger' : 'neutral'}>
              {p.reconciliation_label}
            </Badge>
          )}
          {p.bank_file_export_count > 0 && p.status === 'APPROVED' && <Badge tone="info">In a bank file</Badge>}
        </div>
      ),
    },
    {
      key: 'ref',
      header: 'Bank reference',
      cell: (p) =>
        p.bank_reference ? (
          <span className="font-mono text-xs">
            {p.bank_reference}
            <span className="block text-slate-500">{formatDate(p.paid_on)}</span>
          </span>
        ) : (
          '—'
        ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Payments"
        description="Prepared, approved by a second person, then paid through the bank. No money moves from this system."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Payments' }]}
        actions={
          <>
            {canRecord && f.values.status === 'APPROVED' && (
              <Button variant="outline" icon={<Download className="size-4" />} disabled={!selected.length} loading={exporting} onClick={exportBankFile}>
                Bank file ({selected.length})
              </Button>
            )}
            {hasPermission(PERMISSIONS.FINANCE_PAYMENTS_PREPARE) && (
              <Button icon={<Plus className="size-4" />} onClick={() => setPreparing(true)}>
                Prepare payment
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div role="tablist" aria-label="Payment status" className="flex flex-wrap gap-1">
            {STATUS_TABS.map((t) => (
              <button
                key={t.label}
                role="tab"
                aria-selected={f.values.status === t.value}
                onClick={() => {
                  setSelected([])
                  f.set({ status: t.value })
                }}
                className={`rounded-lg px-3 py-1.5 text-sm ${f.values.status === t.value ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
            <SearchInput label="Search payments" placeholder="Payment number, bank reference or farmer" value={f.search} onChange={f.setSearch} />
            <Select aria-label="Method" value={f.values.method} onChange={(e) => f.set({ method: e.target.value })}>
              <option value="">Any method</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
              <option value="CHEQUE">Cheque</option>
            </Select>
          </div>
        </div>
        <DataTable
          caption="Payments"
          columns={columns}
          rows={list.data?.items}
          rowKey={(p) => p.id}
          loading={list.isLoading}
          error={list.isError ? ApiError.from(list.error).message : null}
          onRetry={() => list.refetch()}
          onRowClick={(p) => navigate(`/finance/payments/${p.id}`)}
          empty={{ title: 'No payments here' }}
        />
        <Pagination meta={list.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} />
      </Card>
      <Drawer open={preparing} onClose={() => setPreparing(false)} title="Prepare payment" description="Someone else approves it before it goes to the bank.">
        {preparing && (
          <PrepareForm initialFarmerId={Number(params.get('farmer') ?? 0)} onDone={(id) => (setPreparing(false), id && navigate(`/finance/payments/${id}`))} />
        )}
      </Drawer>
    </>
  )
}

function PrepareForm({ initialFarmerId, onDone }: { initialFarmerId: number; onDone: (id?: number) => void }) {
  const toast = useToast()
  const prepare = usePreparePayment()
  const preset = useFarmer(initialFarmerId)
  const [farmer, setFarmer] = useState<PickedFarmer | null>(null)
  const chosen = farmer ?? (preset.data ? toPicked({ ...preset.data, village_name: preset.data.location.village_name }) : null)
  const statement = useStatement(chosen?.id ?? 0)
  const [requestId] = useState(newRequestId)
  const [v, setV] = useState({ amount: '', method: 'BANK_TRANSFER', remarks: '', full: false })
  const [error, setError] = useState<string | null>(null)
  const available = statement.data?.available_to_pay

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!chosen) return setError('Choose the farmer.')
    const amount = v.full ? (available ?? '') : v.amount
    const problem = amountProblem(amount, available)
    if (problem) return setError(problem)
    setError(null)
    try {
      const saved = await prepare.mutateAsync({
        farmer: chosen.id,
        amount: amount.replace(/,/g, ''),
        method: v.method,
        remarks: v.remarks,
        client_request_id: requestId,
      })
      toast.success(`${saved.number} prepared`, `${formatRupees(saved.amount)} waiting for approval`)
      onDone(saved.id)
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label="Prepare payment">
      {error && <Alert tone="danger">{error}</Alert>}
      <FormField id="p-farmer" label="Farmer" required>
        <FarmerPicker id="p-farmer" value={chosen} onChange={setFarmer} />
      </FormField>
      {statement.data && (
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-slate-500">Balance due</dt>
            <dd className="font-semibold tabular-nums">{formatRupees(statement.data.balance)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Already in payment</dt>
            <dd className="tabular-nums">{formatRupees(statement.data.in_payment)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-500">Can be paid now</dt>
            <dd className="text-lg font-semibold text-brand-800 tabular-nums">{formatRupees(available)}</dd>
          </div>
          {statement.data.not_yet_priced > 0 && (
            <p className="col-span-2 text-xs text-amber-800">{statement.data.not_yet_priced} accepted deliveries are not yet priced and are not included.</p>
          )}
        </dl>
      )}
      <Checkbox label="Pay the full amount that can be paid now" checked={v.full} onChange={(e) => setV({ ...v, full: e.target.checked })} />
      {!v.full && (
        <FormField id="p-amount" label="Amount (₹)" hint="Part payments are allowed." required>
          <Input id="p-amount" inputMode="decimal" className="tabular-nums" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
        </FormField>
      )}
      <FormField id="p-method" label="Method">
        <Select id="p-method" value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>
          <option value="BANK_TRANSFER">Bank transfer (needs verified bank details)</option>
          <option value="CHEQUE">Cheque</option>
        </Select>
      </FormField>
      <FormField id="p-remarks" label="Remarks">
        <Textarea id="p-remarks" rows={2} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} />
      </FormField>
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={() => onDone()}>
          Cancel
        </Button>
        <Button type="submit" loading={prepare.isPending}>
          Prepare payment
        </Button>
      </DialogFooter>
    </form>
  )
}
