import { Link, useNavigate } from 'react-router'
import { Button, Card, DataTable, PageHeader, Pagination, SearchInput, Select, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useOutstanding } from '../api'
import { formatRupees } from '../money'
import type { OutstandingRow } from '../types'

const KEYS = ['search', 'season', 'owing'] as const

export function OutstandingPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const list = useOutstanding({ ...f.query, page: f.page, page_size: 25 })
  const owing = f.values.owing === 'true'

  const columns: Column<OutstandingRow>[] = [
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (r) => (
        <Link to={`/finance/ledger?farmer=${r.id}`} className="font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
          {r.full_name}
          <span className="block text-xs font-normal text-slate-500">
            {r.farmer_code} · {r.village_name}
          </span>
        </Link>
      ),
    },
    {
      key: 'balance',
      header: owing ? 'Owes the factory' : 'Balance due',
      className: 'text-right tabular-nums font-semibold',
      headerClassName: 'text-right',
      cell: (r) => formatRupees(Math.abs(Number(r.balance))),
    },
    {
      key: 'in',
      header: 'Being paid',
      className: 'text-right tabular-nums',
      headerClassName: 'text-right',
      cell: (r) => (Number(r.in_payment) ? formatRupees(r.in_payment) : '—'),
    },
    ...(!owing && hasPermission(PERMISSIONS.FINANCE_PAYMENTS_PREPARE)
      ? [
          {
            key: 'pay',
            header: <span className="sr-only">Pay</span>,
            className: 'text-right',
            cell: (r: OutstandingRow) => (
              <Button
                size="sm"
                variant="outline"
                disabled={Number(r.balance) - Number(r.in_payment) <= 0}
                onClick={(e) => (e.stopPropagation(), navigate(`/finance/payments?prepare=1&farmer=${r.id}`))}
              >
                Pay
              </Button>
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Outstanding payments"
        description="Farmers with a balance in their ledger."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Outstanding' }]}
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_180px_220px]">
          <SearchInput label="Search farmers" placeholder="Name, Farmer ID or mobile" value={f.search} onChange={f.setSearch} />
          <Select aria-label="Season" value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
            <option value="">All seasons</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Direction" value={f.values.owing} onChange={(e) => f.set({ owing: e.target.value })}>
            <option value="">Money due to farmers</option>
            <option value="true">Farmers owing the factory</option>
          </Select>
        </div>
        <DataTable
          caption="Outstanding balances"
          columns={columns}
          rows={list.data?.items}
          rowKey={(r) => r.id}
          loading={list.isLoading}
          error={list.isError ? ApiError.from(list.error).message : null}
          onRetry={() => list.refetch()}
          onRowClick={(r) => navigate(`/finance/ledger?farmer=${r.id}`)}
          empty={{ title: owing ? 'No farmer owes the factory' : 'Nothing outstanding' }}
        />
        <Pagination meta={list.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} />
      </Card>
    </>
  )
}
