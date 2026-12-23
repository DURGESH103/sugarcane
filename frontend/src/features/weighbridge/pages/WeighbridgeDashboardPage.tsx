import { ClipboardCheck, ClipboardList, Gauge, Keyboard, Scale, Truck } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { SimpleBarChart } from '@/components/charts/SimpleBarChart'
import { Button, Card, CardBody, CardHeader, ErrorState, PageHeader, StatCard } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import { useWeighbridgeSummary } from '../api'
import { kgToQuintals } from '../constants'
import { CalibrationBadge, ConnectionBadge } from '../components/StatusBadges'

const count = new Intl.NumberFormat('en-IN')
const dayLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' })

export function WeighbridgeDashboardPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const summary = useWeighbridgeSummary()
  const s = summary.data
  const canWeigh = hasPermission(PERMISSIONS.WEIGHBRIDGE_WEIGH)

  return (
    <>
      <PageHeader
        title="Weighbridge"
        description="Today's weighments and the state of each weighbridge."
        actions={
          canWeigh && (
            <Button icon={<Scale className="size-4" />} onClick={() => navigate('/weighbridge/desk')}>
              Open weighment desk
            </Button>
          )
        }
      />
      {summary.isError && <ErrorState message={ApiError.from(summary.error).message} onRetry={() => summary.refetch()} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Waiting for gross"
          value={s ? count.format(s.waiting_gross) : '—'}
          hint="Arrived, not weighed"
          icon={<Truck className="size-5" />}
          tone="amber"
          loading={summary.isLoading}
        />
        <StatCard
          label="Waiting for tare"
          value={s ? count.format(s.waiting_tare + s.waiting_confirmation) : '—'}
          hint={s?.waiting_confirmation ? `${s.waiting_confirmation} ready to confirm` : 'Unloading'}
          icon={<Gauge className="size-5" />}
          loading={summary.isLoading}
        />
        <StatCard
          label="Weighed today"
          value={s ? count.format(s.today.completed) : '—'}
          hint={s ? `${kgToQuintals(s.today.net_kg)} net${s.today.manual ? ` · ${s.today.manual} manual` : ''}` : undefined}
          icon={<Scale className="size-5" />}
          tone="accent"
          loading={summary.isLoading}
        />
        <StatCard
          label="Corrections to approve"
          value={s ? count.format(s.pending_corrections) : '—'}
          hint="Need a second person"
          icon={<ClipboardCheck className="size-5" />}
          tone="navy"
          loading={summary.isLoading}
        />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Weighments in the last 14 days" description="Completed weighments per day." />
          <CardBody>
            {s && (
              <>
                <SimpleBarChart
                  ariaLabel="Completed weighments per day for the last 14 days. The figures are in the table below."
                  valueLabel="Weighments"
                  data={s.daily.map((d) => ({ key: d.date, label: dayLabel.format(new Date(`${d.date}T00:00:00`)), value: d.weighments }))}
                />
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-slate-500">Show as a table</summary>
                  <table className="mt-2 w-full">
                    <caption className="sr-only">Weighments per day</caption>
                    <thead>
                      <tr className="text-left text-xs text-slate-500 uppercase">
                        <th scope="col" className="py-1">
                          Day
                        </th>
                        <th scope="col" className="py-1 text-right">
                          Weighments
                        </th>
                        <th scope="col" className="py-1 text-right">
                          Net
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {s.daily.map((d) => (
                        <tr key={d.date}>
                          <td className="py-1">{dayLabel.format(new Date(`${d.date}T00:00:00`))}</td>
                          <td className="py-1 text-right tabular-nums">{d.weighments}</td>
                          <td className="py-1 text-right tabular-nums">{kgToQuintals(d.net_kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            )}
          </CardBody>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Weighbridges"
              actions={
                <Link to="/weighbridge/devices" className="text-sm font-medium text-brand-700 hover:underline">
                  Devices
                </Link>
              }
            />
            <ul className="divide-y divide-slate-100">
              {s?.devices.map((d) => (
                <li key={d.id}>
                  <Link to={`/weighbridge/devices/${d.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-slate-50">
                    <span>
                      <span className="block font-medium text-slate-900">
                        {d.code} · {d.name}
                      </span>
                      <span className="text-xs text-slate-500">
                        {d.last_seen_at ? `Last heard ${formatRelative(d.last_seen_at)}` : 'Agent not connected yet'}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <ConnectionBadge state={d.connection} />
                      <CalibrationBadge state={d.calibration} />
                    </span>
                  </Link>
                </li>
              ))}
              {s?.devices.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">No weighbridge in use.</li>}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Go to" />
            <ul className="divide-y divide-slate-100 text-sm">
              {canWeigh && <QuickLink to="/weighbridge/desk" icon={<Scale className="size-4" />} label="Weighment desk" />}
              {hasPermission(PERMISSIONS.WEIGHBRIDGE_MANUAL) && (
                <QuickLink to="/weighbridge/desk?mode=manual" icon={<Keyboard className="size-4" />} label="Manual weighment" />
              )}
              <QuickLink to="/weighbridge/records" icon={<ClipboardList className="size-4" />} label="Weighment records" />
              <QuickLink to="/weighbridge/corrections" icon={<ClipboardCheck className="size-4" />} label="Corrections" />
              <QuickLink to="/weighbridge/reports" icon={<Gauge className="size-4" />} label="Weighbridge reports" />
            </ul>
          </Card>
        </div>
      </div>
    </>
  )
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
