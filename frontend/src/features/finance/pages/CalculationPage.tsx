import { useState } from 'react'
import { Calculator } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Badge, Button, Card, ConfirmDialog, DataTable, PageHeader, Select, useToast, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { kgToQuintals } from '@/features/weighbridge/constants'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useCalculation, usePostCredits } from '../api'
import { CALC_LABELS, CALC_TONES, formatRupees, signedRupees } from '../money'
import type { CalcState, CalculationRow } from '../types'

const KEYS = ['season', 'state', 'farmer'] as const

/** Price accepted deliveries with the approved rates and post the cane credits to the farmers' ledgers. */
export function CalculationPage() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const seasonId = f.values.season || String(seasons.data?.find((s) => s.status === 'ACTIVE')?.id ?? '')
  const calc = useCalculation({ season: seasonId || undefined, farmer: f.values.farmer || undefined, state: f.values.state || undefined }, !!seasonId)
  const postCredits = usePostCredits()
  const [confirming, setConfirming] = useState(false)
  const c = calc.data
  const pending = c ? c.counts.READY + c.counts.REVISION : 0

  const columns: Column<CalculationRow>[] = [
    {
      key: 'delivery',
      header: 'Delivery',
      cell: (r) => (
        <div>
          <Link to={`/deliveries/${r.delivery.id}`} className="font-mono text-sm font-medium text-slate-900 hover:text-brand-700">
            {r.delivery.delivery_number}
          </Link>
          <p className="text-xs text-slate-500">
            {r.farmer.full_name} · {r.delivery.variety_code}
          </p>
        </div>
      ),
    },
    { key: 'date', header: 'Priced on', cell: (r) => formatDate(r.pricing_date) },
    {
      key: 'qty',
      header: 'Accepted',
      className: 'text-right tabular-nums',
      headerClassName: 'text-right',
      cell: (r) => (
        <div>
          <p>{(Number(r.quantity_kg) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} t</p>
          <p className="text-xs text-slate-500">{kgToQuintals(r.quantity_kg)}</p>
        </div>
      ),
    },
    { key: 'rate', header: 'Rate / t', className: 'text-right tabular-nums', headerClassName: 'text-right', cell: (r) => formatRupees(r.rate_per_tonne) },
    { key: 'amount', header: 'Amount', className: 'text-right tabular-nums font-semibold', headerClassName: 'text-right', cell: (r) => formatRupees(r.amount) },
    { key: 'posted', header: 'Posted', className: 'text-right tabular-nums', headerClassName: 'text-right', cell: (r) => formatRupees(r.posted) },
    {
      key: 'state',
      header: 'State',
      cell: (r) => (
        <div className="space-y-1">
          <Badge tone={CALC_TONES[r.state]}>{CALC_LABELS[r.state]}</Badge>
          {r.state === 'REVISION' && r.difference && <p className="text-xs text-slate-600">{signedRupees(r.difference)}</p>}
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Payment calculation"
        description="Amount = accepted tonnes × the approved rate on the weighment date, rounded once to the paisa. Posting adds the credit to the farmer's ledger."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Payment calculation' }]}
        actions={
          hasPermission(PERMISSIONS.FINANCE_PAYMENTS_PREPARE) && (
            <Button icon={<Calculator className="size-4" />} disabled={!pending} onClick={() => setConfirming(true)}>
              Post {pending} credit{pending === 1 ? '' : 's'}
            </Button>
          )
        }
      />
      {c && c.counts.RATE_MISSING > 0 && (
        <Alert tone="warning" className="mb-4" title={`${c.counts.RATE_MISSING} accepted deliveries have no approved rate`}>
          They are priced as soon as a rate for their season and variety is approved.{' '}
          <Link to="/finance/rates" className="font-medium underline">
            Cane rates
          </Link>
        </Alert>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <Select aria-label="Season" className="w-40" value={seasonId} onChange={(e) => f.set({ season: e.target.value })}>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <div role="tablist" aria-label="State" className="flex flex-wrap gap-1">
            {(['', 'READY', 'REVISION', 'RATE_MISSING', 'POSTED'] as const).map((state) => (
              <button
                key={state || 'all'}
                role="tab"
                aria-selected={f.values.state === state}
                onClick={() => f.set({ state })}
                className={`rounded-lg px-3 py-1.5 text-sm ${f.values.state === state ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100'}`}
              >
                {state ? CALC_LABELS[state as CalcState] : 'All'} {c && state ? `(${c.counts[state as CalcState]})` : ''}
              </button>
            ))}
          </div>
          {c && (
            <p className="ml-auto text-sm text-slate-600">
              To post: <span className="font-semibold text-slate-900">{formatRupees(c.to_post)}</span>
            </p>
          )}
        </div>
        <DataTable
          caption="Deliveries to price"
          columns={columns}
          rows={c?.rows}
          rowKey={(r) => r.delivery.id}
          loading={calc.isLoading}
          error={calc.isError ? ApiError.from(calc.error).message : null}
          onRetry={() => calc.refetch()}
          empty={{ title: 'Nothing here', description: 'Accepted deliveries of the season appear here after their weighment is confirmed.' }}
        />
        {c?.truncated && <p className="px-5 py-3 text-xs text-slate-500">Showing the first 1,000 rows. Posting covers every row.</p>}
      </Card>
      <ConfirmDialog
        open={confirming}
        title="Post cane credits"
        tone="primary"
        message={`Posts ${pending} line(s) worth ${formatRupees(c?.to_post)} to the farmers' ledgers. Posted credits are never edited; later changes add revision lines.`}
        confirmLabel="Post credits"
        loading={postCredits.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          try {
            const result = await postCredits.mutateAsync({ season: Number(seasonId), farmer: f.values.farmer ? Number(f.values.farmer) : undefined })
            toast.success('Credits posted', `${result.posted} new, ${result.revised} revised · ${formatRupees(result.amount)}`)
          } catch (error) {
            toast.error('Could not post', ApiError.from(error).message)
          } finally {
            setConfirming(false)
          }
        }}
      />
    </>
  )
}
