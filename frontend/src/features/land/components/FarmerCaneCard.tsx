import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Button, Card, CardHeader, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useDeliveries } from '@/features/procurement/api'
import { formatQuintals } from '@/features/procurement/constants'
import { DeliveryStatusBadge } from '@/features/procurement/components/DeliveryStatusBadge'
import { formatDate } from '@/lib/format'
import { useLandRecords } from '../api'
import { describeArea } from '../constants'
import { CropStatusBadge } from './CropStatusBadge'

/** Land, current crops and recent deliveries on the staff farmer page. */
export function FarmerCaneCard({ farmerId, farmerStatus }: { farmerId: number; farmerStatus: string }) {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const canViewLand = hasPermission(PERMISSIONS.LAND_VIEW)
  const canViewDeliveries = hasPermission(PERMISSIONS.DELIVERIES_VIEW)
  const land = useLandRecords({ farmer: farmerId, page_size: 10 }, canViewLand)
  const deliveries = useDeliveries({ farmer: farmerId, page_size: 5 }, canViewDeliveries)
  if (!canViewLand && !canViewDeliveries) return null

  return (
    <Card>
      <CardHeader
        title="Land and cane"
        actions={
          canViewLand &&
          hasPermission(PERMISSIONS.LAND_MANAGE) &&
          farmerStatus !== 'REJECTED' && (
            <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => navigate(`/land/new?farmer=${farmerId}`)}>
              Add land
            </Button>
          )
        }
      />
      {canViewLand && (
        <div className="px-5 py-4">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Land</h3>
          {land.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : land.data?.items.length ? (
            <ul className="space-y-2">
              {land.data.items.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Link to={`/land/${l.id}`} className="font-medium text-slate-800 hover:text-brand-700">
                    Survey {l.survey_number}, {l.location.village_name}
                  </Link>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {describeArea(l.area, l.area_unit.name, l.area_hectares)}
                    {l.open_crops.map((c) => (
                      <span key={c.id} className="flex items-center gap-1">
                        {c.variety.code} <CropStatusBadge status={c.status} />
                      </span>
                    ))}
                  </span>
                </li>
              ))}
              {(land.data.pagination.total ?? 0) > land.data.items.length && (
                <li>
                  <Link to={`/land/list?farmer=${farmerId}`} className="text-sm text-brand-700 hover:underline">
                    All {land.data.pagination.total} land records
                  </Link>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No land recorded.</p>
          )}
        </div>
      )}
      {canViewDeliveries && (
        <div className="border-t border-slate-100 px-5 py-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Recent deliveries</h3>
            {!!deliveries.data?.pagination.total && (
              <Link to={`/deliveries/list?farmer=${farmerId}`} className="text-xs text-brand-700 hover:underline">
                All {deliveries.data.pagination.total}
              </Link>
            )}
          </div>
          {deliveries.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : deliveries.data?.items.length ? (
            <ul className="space-y-2">
              {deliveries.data.items.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Link to={`/deliveries/${d.id}`} className="font-mono text-slate-800 hover:text-brand-700">
                    {d.delivery_number}
                  </Link>
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    {formatDate(d.delivery_date)} {d.accepted_weight_kg ? `· ${formatQuintals(d.accepted_weight_kg)}` : ''}
                    <DeliveryStatusBadge status={d.status} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No deliveries yet.</p>
          )}
        </div>
      )}
    </Card>
  )
}
