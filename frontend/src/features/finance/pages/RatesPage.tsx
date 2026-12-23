import { useState } from 'react'
import { Plus, Send } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  Pagination,
  ReasonDialog,
  Select,
  Textarea,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useVarieties } from '@/features/land/api'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useRateAction, useRates, useSaveRate } from '../api'
import { RATE_TONES, amountProblem, formatRupees } from '../money'
import type { CaneRate } from '../types'

const KEYS = ['season', 'status', 'variety'] as const

export function RatesPage() {
  const { hasPermission } = useAuth()
  const me = useCurrentUser()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const varieties = useVarieties(true)
  const list = useRates({ ...f.query, page: f.page, page_size: 20 })
  const action = useRateAction()
  const [editing, setEditing] = useState<CaneRate | 'new' | null>(null)
  const [deciding, setDeciding] = useState<{ rate: CaneRate; action: 'approve' | 'reject' | 'withdraw' } | null>(null)
  const canManage = hasPermission(PERMISSIONS.FINANCE_RATES_MANAGE)
  const canApprove = hasPermission(PERMISSIONS.FINANCE_RATES_APPROVE)

  const columns: Column<CaneRate>[] = [
    {
      key: 'rate',
      header: 'Rate',
      cell: (r) => (
        <div>
          <p className="text-base font-semibold text-slate-900 tabular-nums">{formatRupees(r.rate_per_tonne)} / tonne</p>
          <p className="text-xs text-slate-500">{r.policy_reference}</p>
        </div>
      ),
    },
    {
      key: 'applies',
      header: 'Applies to',
      cell: (r) => (
        <span>
          {r.season.name} · {r.variety ? r.variety.code : 'All varieties'}
        </span>
      ),
    },
    { key: 'from', header: 'From', cell: (r) => formatDate(r.effective_from) },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <div className="space-y-1">
          <Badge tone={RATE_TONES[r.status]} dot>
            {r.status_label}
          </Badge>
          <p className="text-xs text-slate-500">
            {r.decided_by_name ? `${r.status_label} by ${r.decided_by_name}, ${formatDateTime(r.decided_at)}` : `Prepared by ${r.created_by_name}`}
          </p>
          {r.decision_remarks && <p className="text-xs text-slate-600">{r.decision_remarks}</p>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (r) => {
        const own = r.created_by_id === me.id || r.submitted_by_id === me.id
        return (
          <div className="flex flex-wrap justify-end gap-2">
            {canManage && (r.status === 'DRAFT' || r.status === 'REJECTED') && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                Edit
              </Button>
            )}
            {canManage && r.status === 'DRAFT' && (
              <Button
                size="sm"
                variant="outline"
                icon={<Send className="size-4" />}
                onClick={async () => {
                  try {
                    await action.mutateAsync({ id: r.id, action: 'submit' })
                    toast.success('Sent for approval')
                  } catch (error) {
                    toast.error('Could not send', ApiError.from(error).message)
                  }
                }}
              >
                Send for approval
              </Button>
            )}
            {canApprove && r.status === 'PENDING' && !own && (
              <>
                <Button size="sm" variant="outline" onClick={() => setDeciding({ rate: r, action: 'reject' })}>
                  Reject
                </Button>
                <Button size="sm" onClick={() => setDeciding({ rate: r, action: 'approve' })}>
                  Approve
                </Button>
              </>
            )}
            {canApprove && r.status === 'PENDING' && own && <span className="text-xs text-slate-500">Prepared by you</span>}
            {canApprove && r.status === 'APPROVED' && (
              <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setDeciding({ rate: r, action: 'withdraw' })}>
                Withdraw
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
        title="Cane rates"
        description="Rates per tonne by season and variety. Approved rates cannot be changed: a change is a new rate with a later effective date."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Cane rates' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              New rate
            </Button>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
          <Select aria-label="Season" value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
            <option value="">All seasons</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Variety" value={f.values.variety} onChange={(e) => f.set({ variety: e.target.value })}>
            <option value="">Any variety</option>
            {varieties.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code}
              </option>
            ))}
          </Select>
          <Select aria-label="Status" value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
            <option value="">Any status</option>
            <option value="DRAFT">Draft</option>
            <option value="PENDING">Waiting for approval</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="WITHDRAWN">Withdrawn</option>
          </Select>
        </div>
        <DataTable
          caption="Cane rates"
          columns={columns}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isLoading}
          error={list.isError ? ApiError.from(list.error).message : null}
          onRetry={() => list.refetch()}
          empty={{ title: 'No cane rates yet', description: 'Add the rate from the government notification or the board decision for the season.' }}
        />
        <Pagination meta={list.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} />
      </Card>

      <Drawer open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'New cane rate' : 'Edit draft rate'}>
        {editing !== null && <RateForm rate={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Drawer>
      {deciding && (
        <ReasonDialog
          open
          onClose={() => setDeciding(null)}
          title={{ approve: 'Approve rate', reject: 'Reject rate', withdraw: 'Withdraw rate' }[deciding.action]}
          description={
            deciding.action === 'approve'
              ? `${formatRupees(deciding.rate.rate_per_tonne)} per tonne applies from ${formatDate(deciding.rate.effective_from)} and cannot be changed afterwards.`
              : deciding.action === 'withdraw'
                ? 'Only possible while no cane credit has used this rate.'
                : 'The preparer can correct it and send it again.'
          }
          requireText={deciding.action !== 'approve'}
          tone={deciding.action === 'approve' ? 'primary' : 'danger'}
          confirmLabel={{ approve: 'Approve', reject: 'Reject', withdraw: 'Withdraw' }[deciding.action]}
          onConfirm={async (text) => {
            await action.mutateAsync({ id: deciding.rate.id, action: deciding.action, text })
            toast.success(`Rate ${deciding.action === 'approve' ? 'approved' : deciding.action === 'reject' ? 'rejected' : 'withdrawn'}`)
          }}
        />
      )}
    </>
  )
}

function RateForm({ rate, onDone }: { rate: CaneRate | null; onDone: () => void }) {
  const toast = useToast()
  const seasons = useSeasons()
  const varieties = useVarieties()
  const save = useSaveRate(rate?.id)
  const [v, setV] = useState({
    season: rate ? String(rate.season.id) : String(seasons.data?.find((s) => s.status === 'ACTIVE')?.id ?? ''),
    variety: rate?.variety ? String(rate.variety.id) : '',
    rate_per_tonne: rate ? rate.rate_per_tonne : '',
    effective_from: rate?.effective_from ?? '',
    policy_reference: rate?.policy_reference ?? '',
    remarks: rate?.remarks ?? '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value })

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const problems: Record<string, string> = {}
    if (!v.season) problems.season = 'Choose the season.'
    const amount = amountProblem(v.rate_per_tonne)
    if (amount) problems.rate_per_tonne = amount
    if (!v.effective_from) problems.effective_from = 'Choose the date the rate applies from.'
    if (!v.policy_reference.trim()) problems.policy_reference = 'Give the notification or decision this rate comes from.'
    setErrors(problems)
    if (Object.keys(problems).length) return
    setFormError(null)
    try {
      await save.mutateAsync({ ...v, season: Number(v.season), variety: v.variety ? Number(v.variety) : null, rate_per_tonne: v.rate_per_tonne.trim() })
      toast.success('Rate saved as a draft', 'Send it for approval when it is ready.')
      onDone()
    } catch (error) {
      const apiError = ApiError.from(error)
      setErrors(Object.fromEntries(Object.entries(apiError.fields).map(([k, m]) => [k, m[0]!])))
      setFormError(apiError.message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label="Cane rate">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="r-season" label="Season" error={errors.season} required>
        <Select id="r-season" value={v.season} onChange={set('season')}>
          <option value="">Choose…</option>
          {seasons.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="r-variety" label="Variety" hint="Leave as “All varieties” for the general rate. A variety's own rate takes precedence.">
        <Select id="r-variety" value={v.variety} onChange={set('variety')}>
          <option value="">All varieties</option>
          {varieties.data?.map((x) => (
            <option key={x.id} value={x.id}>
              {x.code}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="r-rate" label="Rate per tonne (₹)" error={errors.rate_per_tonne} required>
          <Input id="r-rate" inputMode="decimal" className="tabular-nums" value={v.rate_per_tonne} onChange={set('rate_per_tonne')} />
        </FormField>
        <FormField id="r-from" label="Effective from" error={errors.effective_from} required>
          <Input id="r-from" type="date" value={v.effective_from} onChange={set('effective_from')} />
        </FormField>
      </div>
      <FormField
        id="r-policy"
        label="Notification or decision"
        error={errors.policy_reference}
        hint="For example the FRP notification or board resolution number."
        required
      >
        <Input id="r-policy" value={v.policy_reference} onChange={set('policy_reference')} />
      </FormField>
      <FormField id="r-remarks" label="Remarks">
        <Textarea id="r-remarks" rows={2} value={v.remarks} onChange={set('remarks')} />
      </FormField>
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save draft
        </Button>
      </DialogFooter>
    </form>
  )
}
