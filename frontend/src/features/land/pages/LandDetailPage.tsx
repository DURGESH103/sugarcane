import { useState } from 'react'
import { Archive, ArchiveRestore, Pencil, Plus, Sprout } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, PageHeader, ReasonDialog, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { FarmerStatusBadge } from '@/features/farmers/components/FarmerStatusBadge'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { useLandAction, useLandRecord } from '../api'
import { CropActions } from '../components/CropActions'
import { CropFormDialog } from '../components/CropFormDialog'
import { CropStatusBadge } from '../components/CropStatusBadge'
import { describeArea, formatArea } from '../constants'
import type { LandDetail } from '../types'

export function LandDetailPage() {
  const id = Number(useParams().id)
  const land = useLandRecord(id)
  if (land.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Card>
          <CardBody className="space-y-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </CardBody>
        </Card>
      </div>
    )
  }
  if (land.isError || !land.data) return <ErrorState message={ApiError.from(land.error).message} onRetry={() => land.refetch()} />
  return <LandView land={land.data} />
}

function LandView({ land }: { land: LandDetail }) {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const canManage = hasPermission(PERMISSIONS.LAND_MANAGE)
  const archive = useLandAction(land.id)
  const [dialog, setDialog] = useState<'crop' | 'archive' | null>(null)
  const loc = land.location
  const cropLand = { id: land.id, survey_number: land.survey_number, area: land.area, area_unit: land.area_unit, crops: land.crops }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Survey ${land.survey_number}`}
        description={`${loc.village_name}, Tal. ${loc.taluka_name}, Dist. ${loc.district_name}`}
        breadcrumbs={[{ label: 'Land', to: '/land' }, { label: 'Land records', to: '/land/list' }, { label: `Survey ${land.survey_number}` }]}
        actions={
          canManage &&
          (land.is_active ? (
            <>
              <Button variant="outline" icon={<Archive className="size-4" />} onClick={() => setDialog('archive')}>
                Archive
              </Button>
              <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => navigate(`/land/${land.id}/edit`)}>
                Edit
              </Button>
              <Button icon={<Plus className="size-4" />} onClick={() => setDialog('crop')}>
                Register crop
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              icon={<ArchiveRestore className="size-4" />}
              loading={archive.isPending}
              onClick={async () => {
                try {
                  await archive.mutateAsync({ action: 'restore' })
                  toast.success('Land record restored')
                } catch (error) {
                  toast.error('Could not restore', ApiError.from(error).message)
                }
              }}
            >
              Restore
            </Button>
          ))
        }
      />

      {!land.is_active && (
        <Alert tone="warning" title="Archived land record">
          Archived {formatDateTime(land.archived_at)}
          {land.archived_by_name ? ` by ${land.archived_by_name}` : ''}. Reason: {land.archive_reason}
        </Alert>
      )}
      {land.same_plot_elsewhere.length > 0 && (
        <Alert tone="info" title="Same plot recorded for other farmers">
          <ul className="mt-1 space-y-0.5">
            {land.same_plot_elsewhere.map((h) => (
              <li key={h.id}>
                <Link to={`/land/${h.id}`} className="font-medium underline-offset-2 hover:underline">
                  {h.farmer.full_name}
                </Link>{' '}
                ({h.farmer.farmer_code ?? h.farmer.application_ref}) — {formatArea(h.area, h.area_unit.name)}
                {h.khata_number ? `, khata ${h.khata_number}` : ''}
              </li>
            ))}
          </ul>
          <p className="mt-1">This is normal for co-owned land. Check the shares if the areas look too large.</p>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Plot details" />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <Field label="Area" value={describeArea(land.area, land.area_unit.name, land.area_hectares)} />
              <Field label="Khata number" value={land.khata_number || '—'} />
              <Field label="Irrigation" value={land.irrigation_type_label || 'Not recorded'} />
              <Field label="Village" value={`${loc.village_name}, ${loc.taluka_name}`} />
              <Field label="District" value={`${loc.district_name}, ${loc.state_name}`} />
              <Field label="Added" value={`${formatDate(land.created_at)}${land.created_by_name ? ` by ${land.created_by_name}` : ''}`} />
              {land.remarks && <Field className="sm:col-span-2" label="Remarks" value={land.remarks} />}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Farmer" />
          <CardBody className="space-y-2 text-sm">
            <Link to={`/farmers/${land.farmer.id}`} className="block font-medium text-slate-900 hover:text-brand-700">
              {land.farmer.full_name}
            </Link>
            <p className="font-mono text-xs text-slate-500">{land.farmer.farmer_code ?? land.farmer.application_ref}</p>
            <FarmerStatusBadge status={land.farmer.status} />
            <p className="pt-2">
              <Link to={`/land/list?farmer=${land.farmer.id}&state=all`} className="text-brand-700 hover:underline">
                All land of this farmer
              </Link>
            </p>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Crops" description="Every crop registered on this plot, newest season first." />
        {land.crops.length === 0 ? (
          <EmptyState
            icon={<Sprout className="size-6" />}
            title="No crops registered"
            description="Register this season's cane, or record crops from past seasons."
            action={
              canManage && land.is_active ? (
                <Button icon={<Plus className="size-4" />} onClick={() => setDialog('crop')}>
                  Register crop
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {land.crops.map((crop) => (
              <li key={crop.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/land/crops?land=${land.id}&search=${crop.registration_number}`} className="font-mono text-sm font-medium text-slate-900">
                      {crop.registration_number}
                    </Link>
                    <CropStatusBadge status={crop.status} />
                    <Badge tone="neutral">{crop.season.name}</Badge>
                    {crop.crop_type === 'RATOON' && <Badge tone="accent">Ratoon</Badge>}
                  </div>
                  <p className="text-sm text-slate-700">
                    {crop.variety.code} · {formatArea(crop.planted_area, land.area_unit.name)} · planted {formatDate(crop.planting_date)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {crop.harvest_completed_on
                      ? `Harvested ${formatDate(crop.harvest_completed_on)}`
                      : `Expected harvest ${formatDate(crop.expected_harvest_date)}`}
                  </p>
                </div>
                <CropActions crop={crop} land={cropLand} compact />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <CropFormDialog open={dialog === 'crop'} onClose={() => setDialog(null)} land={cropLand} />
      <ReasonDialog
        open={dialog === 'archive'}
        onClose={() => setDialog(null)}
        title="Archive land record"
        description="Archived land is hidden from lists and cannot get new crops. Its crop history is kept and it can be restored."
        requireText
        tone="danger"
        confirmLabel="Archive"
        onConfirm={async (reason) => {
          await archive.mutateAsync({ action: 'archive', reason })
          toast.success('Land record archived')
        }}
      />
    </div>
  )
}

function Field({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value}</dd>
    </div>
  )
}
