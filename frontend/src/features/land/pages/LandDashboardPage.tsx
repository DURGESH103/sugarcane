import { CalendarClock, ListTree, Map as MapIcon, Plus, Sprout, Tractor, TriangleAlert } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { SimpleBarChart } from '@/components/charts/SimpleBarChart'
import { Alert, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, PageHeader, Select, StatCard } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { plural } from '@/lib/format'
import { useLandSummary } from '../api'
import { CropStatusBadge } from '../components/CropStatusBadge'
import { formatHectares } from '../constants'
import type { CropStatus } from '../types'

const STATUS_ORDER: CropStatus[] = ['REGISTERED', 'HARVESTING', 'HARVESTED', 'CANCELLED']
const count = new Intl.NumberFormat('en-IN')

export function LandDashboardPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const seasonParam = params.get('season') ? Number(params.get('season')) : undefined
  const seasons = useSeasons()
  const summary = useLandSummary(seasonParam)
  const s = summary.data
  const season = s?.season
  const canManage = hasPermission(PERMISSIONS.LAND_MANAGE)
  const seasonQuery = season ? `season=${season.id}` : ''

  return (
    <>
      <PageHeader
        title="Land and crops"
        description={season ? `Season ${season.name}` : 'No season selected'}
        actions={
          <>
            <Select
              aria-label="Season"
              className="w-40"
              value={seasonParam ? String(seasonParam) : season ? String(season.id) : ''}
              onChange={(e) => setParams(e.target.value ? { season: e.target.value } : {}, { replace: true })}
            >
              {!season && <option value="">No active season</option>}
              {seasons.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            {canManage && (
              <Button icon={<Plus className="size-4" />} onClick={() => navigate('/land/new')}>
                Add land
              </Button>
            )}
          </>
        }
      />
      {summary.isError && <ErrorState message={ApiError.from(summary.error).message} onRetry={() => summary.refetch()} />}
      {seasons.data && seasons.data.length === 0 && (
        <Alert tone="info" className="mb-6" title="No seasons yet">
          Crops are registered per season.{' '}
          {hasPermission(PERMISSIONS.SEASONS_MANAGE) ? (
            <Link to="/admin/seasons" className="font-medium underline">
              Add the current season
            </Link>
          ) : (
            'A factory manager adds seasons.'
          )}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Land records"
          value={s ? count.format(s.land.active_records) : '—'}
          hint={s ? `${plural(s.land.farmers_with_land, 'farmer')} · ${formatHectares(s.land.total_hectares)}` : undefined}
          icon={<MapIcon className="size-5" />}
          loading={summary.isLoading}
        />
        <StatCard
          label="Crops this season"
          value={s ? count.format(s.crops.total - (s.crops.by_status.CANCELLED ?? 0)) : '—'}
          hint={s?.season ? `${plural(s.crops.farmers ?? 0, 'farmer')} · ${count.format(s.crops.ratoon ?? 0)} ratoon` : 'Choose a season'}
          icon={<Sprout className="size-5" />}
          tone="accent"
          loading={summary.isLoading}
        />
        <StatCard
          label="Area under cane"
          value={s ? formatHectares(s.crops.planted_hectares) : '—'}
          hint={
            s?.crops.crops_without_hectares
              ? `${s.crops.crops_without_hectares} crops in units without a set size are not included`
              : 'Registered crops, not cancelled'
          }
          icon={<Tractor className="size-5" />}
          tone="navy"
          loading={summary.isLoading}
        />
        <StatCard
          label="Harvest due in 30 days"
          value={s?.season ? count.format(s.crops.harvest_due_30_days ?? 0) : '—'}
          hint={s?.crops.harvest_overdue ? `${s.crops.harvest_overdue} past their expected date and not yet harvesting` : 'Registered crops not yet harvesting'}
          icon={s?.crops.harvest_overdue ? <TriangleAlert className="size-5" /> : <CalendarClock className="size-5" />}
          tone="amber"
          loading={summary.isLoading}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Area by variety" description="Hectares of registered cane (not cancelled) in this season." />
          <CardBody>
            {!s?.by_variety.length ? (
              <EmptyState
                icon={<Sprout className="size-6" />}
                title="No crops in this season"
                description="Crops appear here once registered on land records."
              />
            ) : (
              <>
                <SimpleBarChart
                  layout="horizontal-bars"
                  ariaLabel="Hectares of cane by variety. The same figures are listed in the table below."
                  valueLabel="Area"
                  format={(v) => `${v.toFixed(v < 10 ? 2 : 0)} ha`}
                  height={Math.max(160, Math.min(s.by_variety.length, 12) * 34 + 40)}
                  data={s.by_variety.slice(0, 12).map((v) => ({ key: v.variety_id, label: v.code, value: Number(v.hectares) }))}
                />
                <table className="mt-4 w-full text-sm">
                  <caption className="sr-only">Crops and area by variety</caption>
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs text-slate-500 uppercase">
                      <th scope="col" className="py-2 font-semibold">
                        Variety
                      </th>
                      <th scope="col" className="py-2 text-right font-semibold">
                        Crops
                      </th>
                      <th scope="col" className="py-2 text-right font-semibold">
                        Area
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {s.by_variety.map((v) => (
                      <tr key={v.variety_id}>
                        <td className="py-2">
                          <Link to={`/land/crops?${seasonQuery}&variety=${v.variety_id}`} className="font-medium text-slate-800 hover:text-brand-700">
                            {v.code}
                          </Link>
                          {v.name !== v.code && <span className="ml-2 text-xs text-slate-500">{v.name}</span>}
                        </td>
                        <td className="py-2 text-right tabular-nums">{count.format(v.crops)}</td>
                        <td className="py-2 text-right tabular-nums">{formatHectares(v.hectares)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </CardBody>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Crops by status" />
            <ul className="divide-y divide-slate-100">
              {STATUS_ORDER.map((status) => (
                <li key={status}>
                  <Link to={`/land/crops?${seasonQuery}&status=${status}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                    <CropStatusBadge status={status} />
                    <span className="text-sm font-semibold text-slate-900 tabular-nums">{s ? count.format(s.crops.by_status[status] ?? 0) : '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Go to" />
            <ul className="divide-y divide-slate-100 text-sm">
              <QuickLink to="/land/list" icon={<MapIcon className="size-4" />} label="Land records" />
              <QuickLink to={`/land/crops?${seasonQuery}`} icon={<ListTree className="size-4" />} label="Crop registrations and history" />
              {hasPermission(PERMISSIONS.VARIETIES_MANAGE) && (
                <QuickLink to="/land/masters" icon={<Sprout className="size-4" />} label="Cane varieties and area units" />
              )}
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
