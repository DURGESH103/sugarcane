import { useState } from 'react'
import { BadgeCheck, Ban, CheckCircle2, CircleAlert, ClipboardCheck, History, Pencil, RotateCcw, XCircle } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { Alert, Avatar, Badge, Button, Card, CardBody, CardHeader, ErrorState, PageHeader, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime, maskMobile } from '@/lib/format'
import { useFarmer, useFarmerHistory, type Decision } from '../api'
import { FarmerCaneCard } from '@/features/land/components/FarmerCaneCard'
import { BankAccountCard } from '../components/BankAccountCard'
import { DecisionDialog } from '../components/DecisionDialog'
import { DocumentsCard } from '../components/DocumentsCard'
import { DuplicatesCard } from '../components/DuplicatesCard'
import { FarmerStatusBadge } from '../components/FarmerStatusBadge'
import { STATUS_TONES } from '../constants'
import type { FarmerDetail } from '../types'

export function FarmerDetailPage() {
  const id = Number(useParams().id)
  const query = useFarmer(id)
  const farmer = query.data
  return (
    <>
      <PageHeader
        title={farmer?.full_name ?? 'Farmer'}
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Farmer list', to: '/farmers/list' }, { label: farmer?.full_name ?? '…' }]}
      />
      {query.isLoading ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-48 lg:col-span-2" />
          <Skeleton className="h-48" />
        </div>
      ) : query.isError ? (
        <Card>
          <ErrorState
            title={ApiError.from(query.error).status === 404 ? 'Farmer not found' : undefined}
            message={ApiError.from(query.error).message}
            onRetry={() => query.refetch()}
          />
        </Card>
      ) : farmer ? (
        <FarmerDetailView farmer={farmer} />
      ) : null}
    </>
  )
}

function FarmerDetailView({ farmer }: { farmer: FarmerDetail }) {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [decision, setDecision] = useState<Decision | null>(null)
  const ready = farmer.requirements.length === 0
  const actions: { decision: Decision; label: string; icon: React.ReactNode; variant: 'primary' | 'outline' | 'danger'; disabled?: boolean }[] = []
  if (farmer.status === 'PENDING' && hasPermission(PERMISSIONS.FARMERS_VERIFY))
    actions.push({ decision: 'verify', label: 'Verify registration', icon: <ClipboardCheck className="size-4" />, variant: 'primary', disabled: !ready })
  if (farmer.status === 'VERIFIED' && hasPermission(PERMISSIONS.FARMERS_APPROVE))
    actions.push({ decision: 'approve', label: 'Approve', icon: <CheckCircle2 className="size-4" />, variant: 'primary', disabled: !ready })
  if ((farmer.status === 'PENDING' || farmer.status === 'VERIFIED') && hasPermission(PERMISSIONS.FARMERS_APPROVE))
    actions.push({ decision: 'reject', label: 'Reject', icon: <XCircle className="size-4" />, variant: 'danger' })
  if (farmer.status === 'APPROVED' && hasPermission(PERMISSIONS.FARMERS_SUSPEND))
    actions.push({ decision: 'suspend', label: 'Suspend', icon: <Ban className="size-4" />, variant: 'danger' })
  if (farmer.status === 'SUSPENDED' && hasPermission(PERMISSIONS.FARMERS_SUSPEND))
    actions.push({ decision: 'reactivate', label: 'Reactivate', icon: <RotateCcw className="size-4" />, variant: 'primary' })
  const canEdit = hasPermission(PERMISSIONS.FARMERS_UPDATE) && farmer.status !== 'REJECTED'
  const open = farmer.status === 'PENDING' || farmer.status === 'VERIFIED'

  return (
    <div className="space-y-6">
      {/* Summary */}
      <Card>
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start">
          <Avatar name={farmer.full_name} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FarmerStatusBadge status={farmer.status} />
              <Badge tone="neutral">{farmer.source_label}</Badge>
              {farmer.has_portal_account && <Badge tone="info">Portal access</Badge>}
            </div>
            <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Farmer ID</dt>
                <dd>
                  {farmer.farmer_code ? (
                    <span className="font-mono text-base font-semibold text-slate-900">{farmer.farmer_code}</span>
                  ) : (
                    <span className="text-slate-500">Issued on approval</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Application no.</dt>
                <dd className="font-mono text-slate-800">{farmer.application_ref}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Registered</dt>
                <dd className="text-slate-800">{formatDateTime(farmer.registered_at)}</dd>
              </div>
            </dl>
            {farmer.status_reason && (farmer.status === 'REJECTED' || farmer.status === 'SUSPENDED') && (
              <Alert
                tone={STATUS_TONES[farmer.status] === 'danger' ? 'danger' : 'warning'}
                title={farmer.status === 'REJECTED' ? 'Rejection reason' : 'Suspension reason'}
              >
                {farmer.status_reason}
              </Alert>
            )}
          </div>
          {(actions.length > 0 || canEdit) && (
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {canEdit && (
                <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => navigate(`/farmers/${farmer.id}/edit`)}>
                  Edit
                </Button>
              )}
              {actions.map((a) => (
                <Button
                  key={a.decision}
                  variant={a.variant}
                  icon={a.icon}
                  disabled={a.disabled}
                  title={a.disabled ? 'Complete the checklist first' : undefined}
                  onClick={() => setDecision(a.decision)}
                >
                  {a.label}
                </Button>
              ))}
            </div>
          )}
        </div>
        {open && (
          <div className="border-t border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">{farmer.status === 'PENDING' ? 'Before verification' : 'Before approval'}</h2>
            {ready ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-emerald-700">
                <BadgeCheck className="size-4.5" aria-hidden="true" /> All checks are complete.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5" aria-label="Outstanding checks">
                {farmer.requirements.map((r) => (
                  <li key={r.code} className="flex items-start gap-2 text-sm text-amber-800">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {r.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      <DuplicatesCard farmer={farmer} />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader title="Personal and address details" />
            <CardBody>
              <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                <Field label={farmer.relation_type === 'HUSBAND' ? "Husband's name" : "Father's name"} value={farmer.relative_name} />
                <Field label="Mobile" value={`${maskMobile(farmer.mobile)}${farmer.is_mobile_verified ? ' · verified' : ''}`} />
                <Field label="Date of birth" value={farmer.date_of_birth ? formatDate(farmer.date_of_birth) : '—'} />
                <Field label="Gender" value={farmer.gender_label || '—'} />
                <Field label="Email" value={farmer.email || '—'} />
                <Field label="PIN code" value={farmer.pincode} />
                <Field
                  className="sm:col-span-2"
                  label="Address"
                  value={`${farmer.address_line}, ${farmer.location.village_name}, Tal. ${farmer.location.taluka_name}, Dist. ${farmer.location.district_name}, ${farmer.location.state_name}`}
                />
              </dl>
            </CardBody>
          </Card>
          <DocumentsCard farmer={farmer} />
          <BankAccountCard farmer={farmer} />
          <FarmerCaneCard farmerId={farmer.id} farmerStatus={farmer.status} />
        </div>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Review" />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <Field label="Added by" value={farmer.created_by_name ?? (farmer.source === 'SELF' ? 'The farmer (online)' : '—')} />
                <Field label="Verified by" value={farmer.verified_by_name ? `${farmer.verified_by_name}, ${formatDateTime(farmer.verified_at)}` : '—'} />
                <Field label="Decision by" value={farmer.decided_by_name ? `${farmer.decided_by_name}, ${formatDateTime(farmer.decided_at)}` : '—'} />
              </dl>
            </CardBody>
          </Card>
          <HistoryCard farmerId={farmer.id} />
        </div>
      </div>
      <DecisionDialog farmer={farmer} decision={decision} onClose={() => setDecision(null)} />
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

function HistoryCard({ farmerId }: { farmerId: number }) {
  const query = useFarmerHistory(farmerId)
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <History className="size-4.5 text-slate-500" aria-hidden="true" /> Registration history
          </span>
        }
      />
      <CardBody>
        {query.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : query.isError ? (
          <Alert tone="danger">{ApiError.from(query.error).message}</Alert>
        ) : query.data?.length ? (
          <ol className="relative space-y-5 border-l border-slate-200 pl-5">
            {query.data.map((h) => (
              <li key={h.id} className="relative">
                <span className="absolute top-1 -left-[1.6rem] size-2.5 rounded-full bg-brand-600 ring-4 ring-white" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-900">
                  {h.from_status_label ? `${h.from_status_label} → ${h.to_status_label}` : h.to_status_label}
                </p>
                <p className="text-xs text-slate-500">
                  {h.actor_label} · {formatDateTime(h.created_at)}
                </p>
                {h.remarks && <p className="mt-1 text-sm text-slate-600">{h.remarks}</p>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-slate-500">No history yet.</p>
        )}
      </CardBody>
    </Card>
  )
}
