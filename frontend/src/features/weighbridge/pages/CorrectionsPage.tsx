import { useState } from 'react'
import { Check, ClipboardCheck, X } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, ReasonDialog, Skeleton, useToast } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { displayRegistration } from '@/features/procurement/constants'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import { useCorrections, useDecideCorrection } from '../api'
import { CORRECTION_TONES, formatKg } from '../constants'
import type { Correction, CorrectionStatus } from '../types'

const TABS: { value: CorrectionStatus | ''; label: string }[] = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: '', label: 'All' },
]

export function CorrectionsPage() {
  const { hasPermission } = useAuth()
  const me = useCurrentUser()
  const toast = useToast()
  const [tab, setTab] = useState<CorrectionStatus | ''>('PENDING')
  const list = useCorrections(tab)
  const decide = useDecideCorrection()
  const [deciding, setDeciding] = useState<{ correction: Correction; decision: 'approve' | 'reject' } | null>(null)
  const canApprove = hasPermission(PERMISSIONS.WEIGHBRIDGE_CORRECT_APPROVE)

  return (
    <>
      <PageHeader
        title="Weight corrections"
        description="Corrections need approval by someone other than the person who asked. Original readings are kept."
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Corrections' }]}
      />
      <div role="tablist" aria-label="Correction status" className="mb-4 inline-flex rounded-xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.label}
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn('h-10 rounded-lg px-4 text-sm font-medium', tab === t.value ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600')}
          >
            {t.label}
          </button>
        ))}
      </div>
      <Card>
        {list.isLoading ? (
          <div className="p-5">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : list.isError ? (
          <ErrorState message={ApiError.from(list.error).message} onRetry={() => list.refetch()} />
        ) : !list.data?.items.length ? (
          <EmptyState icon={<ClipboardCheck className="size-6" />} title={tab === 'PENDING' ? 'Nothing waiting for approval' : 'No corrections'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.data.items.map((c) => {
              const own = c.requested_by_id === me.id
              return (
                <li key={c.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/weighbridge/records/${c.weighment_id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700">
                        {c.weighment_slip}
                      </Link>
                      <span className="font-mono text-slate-600">{displayRegistration(c.vehicle_number)}</span>
                      <Badge tone={CORRECTION_TONES[c.status]}>{c.status_label}</Badge>
                    </div>
                    <p className="text-base font-semibold text-slate-900">
                      {c.field_label}: {formatKg(c.current_kg)} → {formatKg(c.corrected_kg)}
                    </p>
                    <p className="text-slate-600">{c.reason}</p>
                    <p className="text-xs text-slate-500">
                      {c.farmer_name} · {c.delivery_number} · requested by {c.requested_by_name}, {formatDateTime(c.requested_at)}
                      {c.decided_by_name && ` · decided by ${c.decided_by_name}${c.decision_remarks ? `: ${c.decision_remarks}` : ''}`}
                    </p>
                  </div>
                  {canApprove && c.status === 'PENDING' && (
                    <div className="flex shrink-0 flex-col items-stretch gap-2 sm:flex-row">
                      {own ? (
                        <p className="text-xs text-slate-500">You requested this; someone else must decide.</p>
                      ) : (
                        <>
                          <Button variant="outline" icon={<X className="size-4" />} onClick={() => setDeciding({ correction: c, decision: 'reject' })}>
                            Reject
                          </Button>
                          <Button icon={<Check className="size-4" />} onClick={() => setDeciding({ correction: c, decision: 'approve' })}>
                            Approve
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      {deciding && (
        <ReasonDialog
          open
          onClose={() => setDeciding(null)}
          title={deciding.decision === 'approve' ? 'Approve correction' : 'Reject correction'}
          description={
            deciding.decision === 'approve'
              ? `The ${deciding.correction.field_label.toLowerCase()} becomes ${formatKg(deciding.correction.corrected_kg)} and the delivery's accepted weight is recalculated. The original reading is kept.`
              : 'The weight stays as it is. The reason is shown to the person who asked.'
          }
          requireText={deciding.decision === 'reject'}
          tone={deciding.decision === 'approve' ? 'primary' : 'danger'}
          confirmLabel={deciding.decision === 'approve' ? 'Approve' : 'Reject'}
          onConfirm={async (remarks) => {
            await decide.mutateAsync({ id: deciding.correction.id, decision: deciding.decision, remarks })
            toast.success(deciding.decision === 'approve' ? 'Correction approved' : 'Correction rejected')
          }}
        />
      )}
    </>
  )
}
