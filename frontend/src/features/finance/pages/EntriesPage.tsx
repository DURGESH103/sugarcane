import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Link } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  Pagination,
  ReasonDialog,
  SearchInput,
  Select,
  Textarea,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import type { PickedFarmer } from '@/features/farmers/picked'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useCreateEntry, useDeductionCategories, useEntries, useEntryAction, useSaveCategory, type EntryAction } from '../api'
import { ENTRY_TONES, amountProblem, formatRupees } from '../money'
import type { EntryKind, FinanceEntry } from '../types'

const COPY: Record<EntryKind, { title: string; one: string; description: string }> = {
  advance: {
    title: 'Advances',
    one: 'advance',
    description: 'Money given to farmers ahead of cane payments. Recovered from their cane credits, oldest first.',
  },
  deduction: { title: 'Deductions', one: 'deduction', description: 'Authorised deductions in categories the factory has defined, each with a reference.' },
  adjustment: { title: 'Adjustments', one: 'adjustment', description: 'Approved credits or debits that correct a farmer’s account.' },
}
const KEYS = ['search', 'status', 'farmer'] as const

export function EntriesPage({ kind }: { kind: EntryKind }) {
  const { hasPermission } = useAuth()
  const me = useCurrentUser()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const list = useEntries(kind, { ...f.query, page: f.page, page_size: 20 })
  const act = useEntryAction(kind)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<{ entry: FinanceEntry; action: EntryAction } | null>(null)
  const canManage = hasPermission(PERMISSIONS.FINANCE_ENTRIES_MANAGE)
  const canApprove = hasPermission(PERMISSIONS.FINANCE_ENTRIES_APPROVE)
  const copy = COPY[kind]

  const columns: Column<FinanceEntry>[] = [
    {
      key: 'number',
      header: copy.title.slice(0, -1),
      cell: (e) => (
        <div>
          <p className="font-mono text-sm font-medium text-slate-900">{e.number}</p>
          <p className="text-xs text-slate-500">
            {kind === 'advance' ? formatDate(e.advance_date) : formatDate(e.created_at)}
            {e.reference ? ` · ${e.reference}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (e) => (
        <Link to={`/finance/ledger?farmer=${e.farmer.id}`} className="text-slate-800 hover:text-brand-700">
          {e.farmer.full_name}
          <span className="block text-xs text-slate-500">{e.farmer.farmer_code}</span>
        </Link>
      ),
    },
    {
      key: 'what',
      header: 'Reason',
      cell: (e) => (
        <div className="max-w-xs text-sm">
          {e.category && <p className="font-medium text-slate-800">{e.category.name}</p>}
          {e.direction_label && <p className="font-medium text-slate-800">{e.direction_label}</p>}
          <p className="text-slate-600">{e.reason}</p>
          {e.delivery_number && <p className="text-xs text-slate-500">Delivery {e.delivery_number}</p>}
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', className: 'text-right tabular-nums font-semibold', headerClassName: 'text-right', cell: (e) => formatRupees(e.amount) },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => (
        <div className="space-y-1">
          <Badge tone={ENTRY_TONES[e.status]} dot>
            {e.status_label}
          </Badge>
          {e.recovery && e.status === 'APPROVED' && (
            <p className="text-xs text-slate-600">
              {e.recovery.state === 'RECOVERED' ? 'Recovered' : `${formatRupees(e.recovery.remaining)} still to recover`}
            </p>
          )}
          <p className="text-xs text-slate-500">
            {e.decided_by_name ? `by ${e.decided_by_name}, ${formatDateTime(e.decided_at)}` : `Recorded by ${e.created_by_name}`}
          </p>
          {(e.decision_remarks || e.reversal_reason) && <p className="text-xs text-slate-600">{e.reversal_reason || e.decision_remarks}</p>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (e) => {
        const own = e.created_by_id === me.id
        return (
          <div className="flex flex-wrap justify-end gap-2">
            {e.status === 'PENDING' && canApprove && !own && (
              <>
                <Button size="sm" variant="outline" onClick={() => setPending({ entry: e, action: 'reject' })}>
                  Reject
                </Button>
                <Button size="sm" onClick={() => setPending({ entry: e, action: 'approve' })}>
                  Approve
                </Button>
              </>
            )}
            {e.status === 'PENDING' && canManage && (
              <Button size="sm" variant="ghost" onClick={() => setPending({ entry: e, action: 'cancel' })}>
                Cancel
              </Button>
            )}
            {e.status === 'APPROVED' && canApprove && (
              <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setPending({ entry: e, action: 'reverse' })}>
                Reverse
              </Button>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: copy.title }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              Record {copy.one}
            </Button>
          )
        }
      />
      {kind === 'deduction' && <CategoriesCard />}
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_200px]">
          <SearchInput label={`Search ${copy.title.toLowerCase()}`} placeholder="Number, reference or farmer" value={f.search} onChange={f.setSearch} />
          <Select aria-label="Status" value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
            <option value="">Any status</option>
            <option value="PENDING">Waiting for approval</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="REVERSED">Reversed</option>
          </Select>
        </div>
        <DataTable
          caption={copy.title}
          columns={columns}
          rows={list.data?.items}
          rowKey={(e) => e.id}
          loading={list.isLoading}
          error={list.isError ? ApiError.from(list.error).message : null}
          onRetry={() => list.refetch()}
          empty={{ title: `No ${copy.title.toLowerCase()}` }}
        />
        <Pagination meta={list.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} />
      </Card>

      <Drawer
        open={creating}
        onClose={() => setCreating(false)}
        title={`Record ${copy.one}`}
        description="It reaches the ledger only after someone else approves it."
      >
        {creating && <EntryForm kind={kind} onDone={() => setCreating(false)} />}
      </Drawer>
      {pending && (
        <ReasonDialog
          open
          onClose={() => setPending(null)}
          title={`${pending.action[0]!.toUpperCase()}${pending.action.slice(1)} ${pending.entry.number}`}
          description={
            pending.action === 'approve'
              ? `${formatRupees(pending.entry.amount)} is posted to ${pending.entry.farmer.full_name}'s ledger.`
              : pending.action === 'reverse'
                ? 'An opposite ledger line is added; the original stays in the history.'
                : undefined
          }
          requireText={pending.action !== 'approve'}
          tone={pending.action === 'approve' ? 'primary' : 'danger'}
          confirmLabel={pending.action[0]!.toUpperCase() + pending.action.slice(1)}
          onConfirm={async (text) => {
            await act.mutateAsync({ id: pending.entry.id, action: pending.action, text })
            toast.success(`${pending.entry.number} updated`)
          }}
        />
      )}
    </>
  )
}

function EntryForm({ kind, onDone }: { kind: EntryKind; onDone: () => void }) {
  const toast = useToast()
  const create = useCreateEntry(kind)
  const categories = useDeductionCategories()
  const [farmer, setFarmer] = useState<PickedFarmer | null>(null)
  const [v, setV] = useState({ amount: '', reference: '', reason: '', advance_date: '', category: '', direction: '', delivery: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value })
  const activeCategories = categories.data?.filter((c) => c.is_active) ?? []

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const problems: Record<string, string> = {}
    if (!farmer) problems.farmer = 'Choose the farmer.'
    const amount = amountProblem(v.amount)
    if (amount) problems.amount = amount
    if (v.reason.trim().length < 5) problems.reason = 'Give a reason of at least 5 characters.'
    if (kind === 'deduction' && !v.category) problems.category = 'Choose a deduction category.'
    if (kind === 'deduction' && !v.reference.trim()) problems.reference = 'Give the bill, voucher or order number.'
    if (kind === 'adjustment' && !v.direction) problems.direction = 'Choose credit or debit.'
    setErrors(problems)
    if (Object.keys(problems).length) return
    setFormError(null)
    try {
      const saved = await create.mutateAsync({
        farmer: farmer!.id,
        amount: v.amount.trim().replace(/,/g, ''),
        reference: v.reference.trim(),
        reason: v.reason.trim(),
        ...(kind === 'advance' && v.advance_date ? { advance_date: v.advance_date } : {}),
        ...(kind === 'deduction' ? { category: Number(v.category) } : {}),
        ...(kind === 'adjustment' ? { direction: v.direction as 'CREDIT' | 'DEBIT' } : {}),
      })
      toast.success(`${saved.number} recorded`, 'Waiting for approval.')
      onDone()
    } catch (error) {
      const apiError = ApiError.from(error)
      setErrors(Object.fromEntries(Object.entries(apiError.fields).map(([k, m]) => [k, m[0]!])))
      setFormError(apiError.message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={`Record ${kind}`}>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="e-farmer" label="Farmer" error={errors.farmer} required>
        <FarmerPicker id="e-farmer" value={farmer} onChange={setFarmer} disabledReason={(x) => (x.status === 'REJECTED' ? 'Registration rejected' : null)} />
      </FormField>
      {kind === 'deduction' && (
        <FormField
          id="e-cat"
          label="Category"
          error={errors.category}
          required
          hint={activeCategories.length ? undefined : 'No categories yet: an accounts manager adds them on this page.'}
        >
          <Select id="e-cat" value={v.category} onChange={set('category')}>
            <option value="">Choose…</option>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      {kind === 'adjustment' && (
        <FormField id="e-dir" label="Direction" error={errors.direction} required>
          <Select id="e-dir" value={v.direction} onChange={set('direction')}>
            <option value="">Choose…</option>
            <option value="CREDIT">Credit to the farmer (increases what is due)</option>
            <option value="DEBIT">Debit from the farmer (reduces what is due)</option>
          </Select>
        </FormField>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="e-amount" label="Amount (₹)" error={errors.amount} required>
          <Input id="e-amount" inputMode="decimal" className="tabular-nums" value={v.amount} onChange={set('amount')} />
        </FormField>
        {kind === 'advance' ? (
          <FormField id="e-date" label="Advance date" hint="Today if left empty.">
            <Input id="e-date" type="date" value={v.advance_date} onChange={set('advance_date')} />
          </FormField>
        ) : (
          <FormField id="e-ref" label="Reference" error={errors.reference} required={kind === 'deduction'}>
            <Input id="e-ref" value={v.reference} onChange={set('reference')} />
          </FormField>
        )}
      </div>
      {kind === 'advance' && (
        <FormField id="e-ref2" label="Reference" hint="Cheque number, cash voucher or bank reference.">
          <Input id="e-ref2" value={v.reference} onChange={set('reference')} />
        </FormField>
      )}
      <FormField id="e-reason" label="Reason" error={errors.reason} required>
        <Textarea id="e-reason" rows={3} value={v.reason} onChange={set('reason')} />
      </FormField>
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={create.isPending}>
          Record for approval
        </Button>
      </DialogFooter>
    </form>
  )
}

function CategoriesCard() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const categories = useDeductionCategories()
  const save = useSaveCategory()
  const [v, setV] = useState({ code: '', name: '' })
  const [error, setError] = useState<string | null>(null)
  const canManage = hasPermission(PERMISSIONS.FINANCE_ENTRIES_APPROVE)
  return (
    <Card className="mb-6">
      <CardHeader title="Deduction categories" description="Deductions are only possible in these categories. None are built in." />
      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap gap-2">
          {categories.data?.map((c) => (
            <Badge key={c.id} tone={c.is_active ? 'brand' : 'neutral'}>
              {c.name} · {c.code}
            </Badge>
          ))}
          {categories.data?.length === 0 && <p className="text-sm text-slate-500">No categories yet.</p>}
        </div>
        {canManage && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!v.code.trim() || !v.name.trim()) return setError('Enter a code and a name.')
              setError(null)
              try {
                await save.mutateAsync(v)
                toast.success('Category added', v.name)
                setV({ code: '', name: '' })
              } catch (err) {
                setError(ApiError.from(err).message)
              }
            }}
          >
            <FormField id="cat-code" label="Code">
              <Input id="cat-code" className="w-36 font-mono uppercase" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} />
            </FormField>
            <FormField id="cat-name" label="Name">
              <Input id="cat-name" className="w-64" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </FormField>
            <Button type="submit" variant="outline" loading={save.isPending}>
              Add category
            </Button>
            {error && <p className="w-full text-sm text-red-600">{error}</p>}
          </form>
        )}
      </div>
    </Card>
  )
}
