import { Bell, ChevronRight, FilePenLine, IndianRupee, MessageSquarePlus, MessagesSquare, Phone, Sprout, Truck, Wallet } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Skeleton } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { FarmerStatusBadge } from '@/features/farmers/components/FarmerStatusBadge'
import type { FarmerStatus } from '@/features/farmers/types'
import { StatementDownload } from '@/features/finance/components/StatementDownload'
import { formatRupees } from '@/features/finance/money'
import { DeliveryStatusBadge } from '@/features/procurement/components/DeliveryStatusBadge'
import { formatQuintals } from '@/features/procurement/constants'
import { useFarmerDashboard } from '@/features/support/api'
import type { FarmerDashboardData } from '@/features/support/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatRelative, greeting, maskMobile, plural } from '@/lib/format'
import { SecurityTip } from '../components/widgets'

export function FarmerDashboard() {
  const user = useCurrentUser()
  const query = useFarmerDashboard()
  const error = query.isError ? ApiError.from(query.error) : null

  return (
    <div className="space-y-5">
      <section aria-label="Welcome" className="overflow-hidden rounded-card bg-brand-700 text-white shadow-card">
        <div className="relative px-5 py-6">
          <Sprout aria-hidden="true" className="absolute -right-4 -bottom-6 size-32 text-white/8" />
          <p className="text-sm text-brand-100">{greeting()},</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">{user.full_name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-brand-50">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="size-4" aria-hidden="true" /> {maskMobile(user.mobile)}
            </span>
            {query.data && <span className="font-mono">· {query.data.farmer.farmer_code ?? query.data.farmer.application_ref}</span>}
          </div>
        </div>
      </section>

      {query.isLoading ? (
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : error ? (
        error.status === 404 ? (
          <Card className="px-4 py-4 text-sm">
            <p className="font-medium text-slate-900">No grower record linked yet</p>
            <p className="mt-1 text-slate-500">Your cane deliveries and payments appear here once the factory links your grower registration.</p>
          </Card>
        ) : (
          <ErrorState message={error.message} onRetry={() => query.refetch()} />
        )
      ) : (
        query.data && <Summary data={query.data} />
      )}

      <SecurityTip />
    </div>
  )
}

function Summary({ data }: { data: FarmerDashboardData }) {
  const navigate = useNavigate()
  const { farmer, supply, money } = data
  const balance = Number(money.balance)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{farmer.village_name}</p>
        <FarmerStatusBadge status={farmer.status as FarmerStatus} />
      </div>

      <Notices data={data} />

      <section aria-label="This account" className="grid grid-cols-2 gap-3">
        <Tile
          to="/farmer/cane?tab=deliveries"
          icon={<Truck className="size-5" />}
          label="Cane accepted"
          value={formatQuintals(supply.accepted_kg)}
          hint={plural(supply.accepted_deliveries, 'delivery', 'deliveries')}
        />
        <Tile
          to="/farmer/payments"
          icon={<IndianRupee className="size-5" />}
          label="Cane value"
          value={formatRupees(money.total_payable)}
          hint={money.not_yet_priced ? `${money.not_yet_priced} not priced yet` : 'All priced'}
        />
        <Tile
          to="/farmer/payments"
          icon={<Wallet className="size-5" />}
          label="Paid to you"
          value={formatRupees(money.received)}
          hint={Number(money.advances) ? `Advances ${formatRupees(money.advances)}` : undefined}
        />
        <Tile
          to="/farmer/payments"
          icon={<Wallet className="size-5" />}
          label={balance < 0 ? 'You owe' : 'Still to be paid'}
          value={formatRupees(Math.abs(balance).toFixed(2))}
          hint={Number(money.deductions) ? `After deductions of ${formatRupees(money.deductions)}` : undefined}
          strong
        />
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <StatementDownload />
        <Button variant="outline" icon={<MessageSquarePlus className="size-4" />} onClick={() => navigate('/farmer/help/new')}>
          Raise a complaint
        </Button>
      </div>

      <Card>
        <CardHeader
          title="Latest deliveries"
          actions={
            <Link to="/farmer/cane?tab=deliveries" className="text-sm font-medium text-brand-700 hover:underline">
              All
            </Link>
          }
        />
        {data.recent_deliveries.length ? (
          <ul className="divide-y divide-slate-100">
            {data.recent_deliveries.map((d) => (
              <li key={d.id}>
                <Link to={`/farmer/cane/deliveries/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-sm font-medium text-slate-900">{d.delivery_number}</p>
                    <p className="text-xs text-slate-500">
                      {formatDate(d.delivery_date)} · {d.accepted_weight_kg ? formatQuintals(d.accepted_weight_kg) : d.weighment_status_label}
                    </p>
                  </div>
                  <DeliveryStatusBadge status={d.status} />
                  <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-sm text-slate-500">No deliveries yet. Each load you send to the factory appears here.</p>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Notifications"
          actions={
            <Link to="/farmer/notifications" className="text-sm font-medium text-brand-700 hover:underline">
              {data.notifications.unread ? `${data.notifications.unread} unread` : 'All'}
            </Link>
          }
        />
        {data.notifications.latest.length ? (
          <ul className="divide-y divide-slate-100">
            {data.notifications.latest.map((n) => (
              <li key={n.id} className="flex gap-3 px-4 py-3">
                <Bell className={n.read ? 'mt-0.5 size-4 shrink-0 text-slate-300' : 'mt-0.5 size-4 shrink-0 text-brand-600'} aria-hidden="true" />
                <div className="min-w-0 text-sm">
                  <p className={n.read ? 'text-slate-700' : 'font-medium text-slate-900'}>{n.title}</p>
                  <p className="text-xs text-slate-500">{formatRelative(n.created_at)}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-sm text-slate-500">Nothing yet.</p>
        )}
      </Card>
    </>
  )
}

function Notices({ data }: { data: FarmerDashboardData }) {
  const items = []
  if (data.unread_complaints) {
    items.push(
      <Link
        key="cmp"
        to="/farmer/help"
        className="flex items-center gap-3 rounded-card border border-brand-200 bg-brand-50 px-4 py-3 text-sm font-medium text-brand-900 hover:bg-brand-100"
      >
        <MessagesSquare className="size-5 shrink-0" aria-hidden="true" />
        <span className="flex-1">The office replied to {plural(data.unread_complaints, 'complaint')}</span>
        <ChevronRight className="size-5" aria-hidden="true" />
      </Link>,
    )
  } else if (data.open_complaints) {
    items.push(
      <Link
        key="open"
        to="/farmer/help"
        className="flex items-center gap-3 rounded-card border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 hover:bg-slate-50"
      >
        <MessagesSquare className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
        <span className="flex-1">{plural(data.open_complaints, 'complaint')} waiting for the office</span>
        <Badge tone="warning">Open</Badge>
      </Link>,
    )
  }
  if (data.pending_change_request) {
    items.push(
      <Link
        key="pcr"
        to="/farmer/record"
        className="flex items-center gap-3 rounded-card border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 hover:bg-slate-50"
      >
        <FilePenLine className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
        <span className="flex-1">Your request to change your details is waiting for review</span>
        <ChevronRight className="size-5 text-slate-400" aria-hidden="true" />
      </Link>,
    )
  }
  if (data.farmer.status === 'SUSPENDED') {
    items.push(
      <Alert key="susp" tone="warning">
        Your grower registration is suspended. Contact the cane development office.
      </Alert>,
    )
  }
  return items.length ? <div className="space-y-2">{items}</div> : null
}

function Tile({ to, icon, label, value, hint, strong }: { to: string; icon: React.ReactNode; label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <Link
      to={to}
      className={
        strong
          ? 'rounded-card bg-brand-50 p-4 ring-1 ring-brand-200 hover:bg-brand-100'
          : 'rounded-card bg-white p-4 shadow-card ring-1 ring-slate-200/70 hover:bg-slate-50'
      }
    >
      <span className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <span className="text-brand-700" aria-hidden="true">
          {icon}
        </span>
        {label}
      </span>
      <span className="mt-1.5 block text-lg font-semibold text-slate-900 tabular-nums sm:text-xl">{value}</span>
      {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
    </Link>
  )
}
