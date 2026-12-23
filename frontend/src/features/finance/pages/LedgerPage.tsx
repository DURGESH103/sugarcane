import { useState } from 'react'
import { Wallet } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { Button, Card, CardHeader, DataTable, PageHeader, Pagination, Select, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useFarmer } from '@/features/farmers/api'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import { toPicked } from '@/features/farmers/picked'
import { useSeasons } from '@/features/seasons/api'
import { StatementDownload } from '../components/StatementDownload'
import { kgToQuintals } from '@/features/weighbridge/constants'
import { ApiError } from '@/lib/api'
import { formatDate, plural } from '@/lib/format'
import { useLedger, useStatement } from '../api'
import { formatRupees, signedRupees } from '../money'
import type { LedgerLine, Statement } from '../types'

export function LedgerPage() {
  const { hasPermission } = useAuth()
  const [params, setParams] = useSearchParams()
  const farmerId = Number(params.get('farmer') ?? 0)
  const season = params.get('season') ? Number(params.get('season')) : undefined
  const [page, setPage] = useState(1)
  const farmer = useFarmer(farmerId)
  const seasons = useSeasons()
  const statement = useStatement(farmerId, season)
  const ledger = useLedger({ farmer: farmerId, season, page, page_size: 25 })
  const picked = farmer.data ? toPicked({ ...farmer.data, village_name: farmer.data.location.village_name }) : null

  return (
    <>
      <PageHeader
        title="Farmer ledger"
        description="Every credit and debit of a farmer's account, newest first, with the balance after each line."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Ledger' }]}
        actions={
          farmerId > 0 &&
          hasPermission(PERMISSIONS.FINANCE_PAYMENTS_PREPARE) && (
            <Link to={`/finance/payments?prepare=1&farmer=${farmerId}`}>
              <Button icon={<Wallet className="size-4" />}>Prepare payment</Button>
            </Link>
          )
        }
      />
      <Card className="mb-6">
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
          <FarmerPicker
            id="ledger-farmer"
            value={picked}
            onChange={(f) => {
              setPage(1)
              setParams(f ? { farmer: String(f.id) } : {}, { replace: true })
            }}
          />
          <Select
            aria-label="Season"
            value={season ? String(season) : ''}
            onChange={(e) => setParams({ farmer: String(farmerId), ...(e.target.value ? { season: e.target.value } : {}) }, { replace: true })}
            disabled={!farmerId}
          >
            <option value="">All seasons</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
      </Card>
      {farmerId > 0 && statement.data && <StatementCard s={statement.data} />}
      {farmerId > 0 && (
        <Card className="mt-6">
          <CardHeader title="Ledger" actions={<StatementDownload farmerId={farmerId} season={season} />} />
          <LedgerTable
            rows={ledger.data?.items}
            loading={ledger.isLoading}
            error={ledger.isError ? ApiError.from(ledger.error).message : null}
            onRetry={() => ledger.refetch()}
          />
          <Pagination meta={ledger.data?.pagination} onPageChange={setPage} />
        </Card>
      )}
    </>
  )
}

/** An amount taken off the balance: "− ₹500.00", or plain "₹0.00" when nothing was taken. */
function minus(value: string) {
  return Number(value) ? `− ${formatRupees(value)}` : formatRupees(0)
}

export function StatementCard({ s, farmerView }: { s: Statement; farmerView?: boolean }) {
  const items: [string, string, string?][] = [
    [
      'Accepted cane',
      `${(Number(s.accepted_kg) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} t`,
      `${kgToQuintals(s.accepted_kg)} · ${plural(s.accepted_deliveries, 'delivery', 'deliveries')}`,
    ],
    ['Cane amount', formatRupees(s.cane_amount)],
    ['Adjustments', signedRupees(s.adjustments)],
    ['Advances', minus(s.advances), Number(s.advance_remaining) > 0 ? `${formatRupees(s.advance_remaining)} not yet recovered` : undefined],
    ['Deductions', minus(s.deductions)],
    [farmerView ? 'Payments received' : 'Payments', minus(s.payments)],
  ]
  const owing = Number(s.balance) < 0
  return (
    <Card>
      <div className="grid gap-4 p-5 lg:grid-cols-[1fr_auto]">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          {items.map(([label, value, hint]) => (
            <div key={label}>
              <dt className="text-slate-500">{label}</dt>
              <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">{value}</dd>
              {hint && <dd className="text-xs text-slate-500">{hint}</dd>}
            </div>
          ))}
        </dl>
        <div className={`rounded-lg px-5 py-4 text-right ${owing ? 'bg-amber-50' : 'bg-brand-50'}`}>
          <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
            {owing ? 'Owed to the factory' : farmerView ? 'Still to be paid to you' : 'Balance due'}
          </p>
          <p className="mt-1 text-3xl font-bold text-slate-900 tabular-nums">{formatRupees(Math.abs(Number(s.balance)))}</p>
          {Number(s.in_payment) > 0 && <p className="text-xs text-slate-600">{formatRupees(s.in_payment)} being paid</p>}
          {s.not_yet_priced > 0 && <p className="text-xs text-amber-800">{plural(s.not_yet_priced, 'delivery', 'deliveries')} not yet priced</p>}
        </div>
      </div>
      {s.rates.length > 0 && (
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
          Rates applied: {s.rates.map((r) => `${r.variety} ${formatRupees(r.rate_per_tonne)}/t from ${formatDate(r.effective_from)} (${r.season})`).join('; ')}
        </p>
      )}
    </Card>
  )
}

export function LedgerTable({
  rows,
  loading,
  error,
  onRetry,
}: {
  rows: LedgerLine[] | undefined
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  const columns: Column<LedgerLine>[] = [
    { key: 'date', header: 'Date', cell: (l) => <span className="whitespace-nowrap">{formatDate(l.entry_date)}</span> },
    {
      key: 'what',
      header: 'Details',
      cell: (l) => (
        <div>
          <p className="font-medium text-slate-800">{l.entry_type_label}</p>
          <p className="text-xs text-slate-600">{l.description}</p>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      className: 'text-right tabular-nums',
      headerClassName: 'text-right',
      cell: (l) => <span className={Number(l.amount) >= 0 ? 'text-emerald-800' : 'text-slate-900'}>{signedRupees(l.amount)}</span>,
    },
    {
      key: 'balance',
      header: 'Balance',
      className: 'text-right tabular-nums font-medium',
      headerClassName: 'text-right',
      cell: (l) => formatRupees(l.running_balance),
    },
  ]
  return (
    <DataTable
      caption="Ledger"
      columns={columns}
      rows={rows}
      rowKey={(l) => l.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={{ title: 'No entries yet', description: 'Cane credits appear after the deliveries are priced.' }}
    />
  )
}
