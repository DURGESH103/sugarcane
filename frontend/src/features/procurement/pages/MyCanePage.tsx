import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ChevronRight, MapPin, Sprout, Truck } from 'lucide-react'
import { Card, CardBody, EmptyState, ErrorState, Pagination, Skeleton } from '@/components/ui'
import { useOwnLand } from '@/features/land/api'
import { CropStatusBadge } from '@/features/land/components/CropStatusBadge'
import { describeArea, formatArea } from '@/features/land/constants'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { useOwnDeliveries } from '../api'
import { displayRegistration, formatQuintals } from '../constants'
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge'

type Tab = 'land' | 'deliveries'

/** The farmer's own land, crops and cane deliveries (read-only). */
export function MyCanePage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'deliveries' ? 'deliveries' : 'land'
  const setTab = (next: Tab) => setParams(next === 'land' ? {} : { tab: next }, { replace: true })
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-slate-900">My cane</h1>
      <div role="tablist" aria-label="My cane" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {(
          [
            ['land', 'Land and crops', Sprout],
            ['deliveries', 'Deliveries', Truck],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            onClick={() => setTab(key)}
            className={cn(
              'flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium',
              tab === key ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600',
            )}
          >
            <Icon className="size-4" aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'land' ? <MyLand /> : <MyDeliveries />}
      </div>
    </div>
  )
}

function MyLand() {
  const land = useOwnLand()
  if (land.isLoading) return <Skeleton className="h-32 w-full" />
  if (land.isError) return <ErrorState message={ApiError.from(land.error).message} onRetry={() => land.refetch()} />
  if (!land.data?.length) {
    return (
      <Card>
        <EmptyState
          icon={<MapPin className="size-6" />}
          title="No land recorded yet"
          description="The factory's registration office records your land and crops. Visit them with your land papers."
        />
      </Card>
    )
  }
  return (
    <ul className="space-y-3">
      {land.data.map((l) => (
        <li key={l.id}>
          <Card>
            <CardBody className="space-y-3">
              <div>
                <p className="font-semibold text-slate-900">Survey {l.survey_number}</p>
                <p className="text-sm text-slate-600">
                  {l.location.village_name}, {l.location.taluka_name} · {describeArea(l.area, l.area_unit.name, l.area_hectares)}
                </p>
                {l.irrigation_type_label && <p className="text-xs text-slate-500">{l.irrigation_type_label}</p>}
              </div>
              {l.crops.length === 0 ? (
                <p className="text-sm text-slate-500">No crop registered on this land.</p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {l.crops.map((c) => (
                    <li key={c.id} className="space-y-1 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">
                          {c.variety.code} <span className="font-normal text-slate-500">· {c.season.name}</span>
                        </span>
                        <CropStatusBadge status={c.status} />
                      </div>
                      <p className="text-xs text-slate-600">
                        {c.crop_type_label} · {formatArea(c.planted_area, l.area_unit.name)} · planted {formatDate(c.planting_date)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {c.harvest_completed_on ? `Harvested ${formatDate(c.harvest_completed_on)}` : `Expected harvest ${formatDate(c.expected_harvest_date)}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </li>
      ))}
    </ul>
  )
}

function MyDeliveries() {
  const [page, setPage] = useState(1)
  const deliveries = useOwnDeliveries({ page })
  if (deliveries.isLoading) return <Skeleton className="h-32 w-full" />
  if (deliveries.isError) return <ErrorState message={ApiError.from(deliveries.error).message} onRetry={() => deliveries.refetch()} />
  if (!deliveries.data?.items.length) {
    return (
      <Card>
        <EmptyState icon={<Truck className="size-6" />} title="No deliveries yet" description="Each load of cane you send to the factory appears here." />
      </Card>
    )
  }
  return (
    <Card>
      <ul className="divide-y divide-slate-100">
        {deliveries.data.items.map((d) => (
          <li key={d.id}>
            <Link to={`/farmer/cane/deliveries/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-medium text-slate-900">{d.delivery_number}</p>
                    <p className="text-xs text-slate-500">
                      {formatDate(d.delivery_date)} · {d.variety.code}
                      {d.vehicle_number ? ` · ${displayRegistration(d.vehicle_number)}` : ''}
                    </p>
                  </div>
                  <DeliveryStatusBadge status={d.status} />
                </div>
                <p className="text-sm text-slate-700">
                  {d.accepted_weight_kg
                    ? `Accepted ${formatQuintals(d.accepted_weight_kg)}`
                    : d.status === 'REJECTED'
                      ? `Rejected: ${d.status_reason}`
                      : d.weighment_status_label}
                </p>
              </div>
              <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <Pagination meta={deliveries.data.pagination} onPageChange={setPage} disabled={deliveries.isFetching} />
    </Card>
  )
}
