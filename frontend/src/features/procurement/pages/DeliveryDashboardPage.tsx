import { BarChart3, CalendarDays, ClipboardList, Factory, Plus, Truck, Users, Warehouse } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { SimpleBarChart } from '@/components/charts/SimpleBarChart'
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, PageHeader, Select, StatCard } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatRelative, plural } from '@/lib/format'
import { useDeliveries, useDeliverySummary } from '../api'
import { displayRegistration, formatQuintals } from '../constants'
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge'
import type { DeliveryStatus } from '../types'

const count = new Intl.NumberFormat('en-IN')
const dayLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' })
const STATUS_ORDER: DeliveryStatus[] = ['REGISTERED', 'ARRIVED', 'ACCEPTED', 'REJECTED', 'CANCELLED']

export function DeliveryDashboardPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const seasonParam = params.get('season') ? Number(params.get('season')) : undefined
  const seasons = useSeasons()
  const summary = useDeliverySummary(seasonParam)
  const atGate = useDeliveries({ status: 'ARRIVED', ordering: 'arrived_at', page_size: 8 })
  const s = summary.data
  const today = s?.today.date ?? ''

  return (
    <>
      <PageHeader
        title="Cane deliveries"
        description={s?.season ? `Season ${s.season.name}` : 'No active season'}
        actions={
          <>
            <Select
              aria-label="Season"
              className="w-40"
              value={seasonParam ? String(seasonParam) : s?.season ? String(s.season.id) : ''}
              onChange={(e) => setParams(e.target.value ? { season: e.target.value } : {}, { replace: true })}
            >
              {!s?.season && <option value="">No active season</option>}
              {seasons.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            {hasPermission(PERMISSIONS.DELIVERIES_CREATE) && (
              <Button icon={<Plus className="size-4" />} onClick={() => navigate('/deliveries/new')}>
                New delivery
              </Button>
            )}
          </>
        }
      />
      {summary.isError && <ErrorState message={ApiError.from(summary.error).message} onRetry={() => summary.refetch()} />}
      {s && !s.season && (
        <Alert tone="warning" className="mb-6" title="No season is active">
          Deliveries cannot be registered until a factory manager opens the season.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="At the factory now"
          value={s ? count.format(s.open.at_factory) : '—'}
          hint="Arrived, waiting for weighment"
          icon={<Factory className="size-5" />}
          tone="amber"
          loading={summary.isLoading}
        />
        <StatCard
          label="Expected"
          value={s ? count.format(s.open.registered) : '—'}
          hint={s?.open.registered_without_vehicle ? `${s.open.registered_without_vehicle} without a vehicle yet` : 'Registered, not yet arrived'}
          icon={<Truck className="size-5" />}
          loading={summary.isLoading}
        />
        <StatCard
          label="Today"
          value={s ? count.format(STATUS_ORDER.filter((x) => x !== 'CANCELLED').reduce((n, x) => n + (s.today.by_status[x] ?? 0), 0)) : '—'}
          hint={s ? weighed(s.today.accepted_weight_kg) : undefined}
          icon={<CalendarDays className="size-5" />}
          tone="accent"
          loading={summary.isLoading}
        />
        <StatCard
          label="This season"
          value={s?.season_totals ? count.format(s.season_totals.deliveries) : '—'}
          hint={s?.season_totals ? `${plural(s.season_totals.farmers, 'farmer')} · ${weighed(s.season_totals.accepted_weight_kg)}` : undefined}
          icon={<Users className="size-5" />}
          tone="navy"
          loading={summary.isLoading}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Deliveries in the last 14 days" description="Not counting cancelled deliveries." />
          <CardBody>
            {s?.daily.length ? (
              <>
                <SimpleBarChart
                  ariaLabel="Number of deliveries per day for the last 14 days. The figures are listed in the table below."
                  valueLabel="Deliveries"
                  data={s.daily.map((d) => ({ key: d.date, label: dayLabel.format(new Date(`${d.date}T00:00:00`)), value: d.deliveries }))}
                />
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-slate-500">Show as a table</summary>
                  <table className="mt-2 w-full">
                    <caption className="sr-only">Deliveries per day</caption>
                    <thead>
                      <tr className="text-left text-xs text-slate-500 uppercase">
                        <th scope="col" className="py-1 font-semibold">
                          Day
                        </th>
                        <th scope="col" className="py-1 text-right font-semibold">
                          Deliveries
                        </th>
                        <th scope="col" className="py-1 text-right font-semibold">
                          Accepted
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {s.daily.map((d) => (
                        <tr key={d.date}>
                          <td className="py-1">{dayLabel.format(new Date(`${d.date}T00:00:00`))}</td>
                          <td className="py-1 text-right tabular-nums">{d.deliveries}</td>
                          <td className="py-1 text-right tabular-nums">{formatQuintals(d.accepted_weight_kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">Choose or open a season to see daily deliveries.</p>
            )}
          </CardBody>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Waiting for weighment"
              actions={
                <Link to="/deliveries/list?status=ARRIVED" className="text-sm font-medium text-brand-700 hover:underline">
                  View all
                </Link>
              }
            />
            {atGate.data?.items.length ? (
              <ul className="divide-y divide-slate-100">
                {atGate.data.items.map((d) => (
                  <li key={d.id}>
                    <Link to={`/deliveries/${d.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block font-mono text-sm font-medium text-slate-900">
                          {d.vehicle ? displayRegistration(d.vehicle.registration_number) : d.delivery_number}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {d.farmer.full_name} · {d.variety.code}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">{formatRelative(d.arrived_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-slate-500">{atGate.isLoading ? 'Loading…' : 'No vehicles are waiting.'}</p>
            )}
          </Card>
          <Card>
            <CardHeader title="Today by status" />
            <ul className="divide-y divide-slate-100">
              {STATUS_ORDER.map((status) => (
                <li key={status}>
                  <Link
                    to={`/deliveries/list?status=${status}&date_from=${today}&date_to=${today}`}
                    className="flex items-center justify-between px-5 py-2.5 hover:bg-slate-50"
                  >
                    <DeliveryStatusBadge status={status} />
                    <span className="text-sm font-semibold tabular-nums">{s ? count.format(s.today.by_status[status] ?? 0) : '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Go to" />
            <ul className="divide-y divide-slate-100 text-sm">
              <QuickLink to="/deliveries/list" icon={<ClipboardList className="size-4" />} label="All deliveries" />
              <QuickLink to="/deliveries/reports" icon={<BarChart3 className="size-4" />} label="Delivery reports" />
              <QuickLink to="/deliveries/vehicles" icon={<Truck className="size-4" />} label="Vehicles" />
              <QuickLink to="/deliveries/transporters" icon={<Warehouse className="size-4" />} label="Transporters" />
            </ul>
          </Card>
        </div>
      </div>
    </>
  )
}

/** Accepted weight comes from completed weighments; say so instead of showing a misleading zero. */
function weighed(kg: string | number) {
  return Number(kg) > 0 ? `${formatQuintals(kg)} accepted` : 'no cane weighed yet'
}

function QuickLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <li>
      <Link to={to} className="flex items-center gap-3 px-5 py-3 text-slate-700 hover:bg-slate-50 hover:text-brand-700">
        <span className="text-slate-400" aria-hidden="true">
          {icon}
        </span>
        {label}
      </Link>
    </li>
  )
}
