import { useState } from 'react'
import { AlertTriangle, ClipboardCheck } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Avatar, Badge, Card, DataTable, PageHeader, Pagination, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatRelative, maskMobile } from '@/lib/format'
import { useFarmers, useFarmerStats } from '../api'
import { SOURCE_LABELS } from '../constants'
import type { FarmerListItem } from '../types'

type Stage = 'verification' | 'approval'

/** Work queues: registrations waiting for verification (officers) or a decision (approvers). Oldest first. */
export function PendingRegistrationsPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const canVerify = hasPermission(PERMISSIONS.FARMERS_VERIFY)
  const canApprove = hasPermission(PERMISSIONS.FARMERS_APPROVE)
  const requested = params.get('stage') as Stage | null
  const stage: Stage = requested === 'approval' || (!requested && !canVerify && canApprove) ? 'approval' : 'verification'
  const [page, setPage] = useState(1)
  const stats = useFarmerStats()
  const query = useFarmers({ page, page_size: 20, status: stage === 'approval' ? 'VERIFIED' : 'PENDING', ordering: 'registered_at' })

  const tabs: { key: Stage; label: string; count?: number }[] = [
    { key: 'verification', label: 'Waiting for verification', count: stats.data?.by_status.PENDING },
    { key: 'approval', label: 'Waiting for approval', count: stats.data?.by_status.VERIFIED },
  ]

  const checks = (f: FarmerListItem) => (
    <div className="flex flex-wrap gap-1.5">
      {f.has_possible_duplicates && (
        <Badge tone="danger">
          <AlertTriangle className="size-3" aria-hidden="true" /> Possible duplicate
        </Badge>
      )}
      {f.pending_documents > 0 && (
        <Badge tone="warning">
          {f.pending_documents} document{f.pending_documents > 1 ? 's' : ''} to check
        </Badge>
      )}
      {!f.bank_verified && <Badge tone="warning">Bank not verified</Badge>}
      {!f.has_possible_duplicates && f.pending_documents === 0 && f.bank_verified && <Badge tone="success">Ready</Badge>}
    </div>
  )

  const columns: Column<FarmerListItem>[] = [
    {
      key: 'farmer',
      header: 'Applicant',
      cell: (f) => (
        <div className="flex items-center gap-3">
          <Avatar name={f.full_name} size="sm" />
          <div className="min-w-0">
            <Link to={`/farmers/${f.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
              {f.full_name}
            </Link>
            <p className="font-mono text-xs text-slate-500">{f.application_ref}</p>
          </div>
        </div>
      ),
    },
    { key: 'mobile', header: 'Mobile', cell: (f) => <span className="whitespace-nowrap">{maskMobile(f.mobile)}</span> },
    { key: 'village', header: 'Village', cell: (f) => `${f.village_name}, ${f.taluka_name}` },
    { key: 'checks', header: 'Checks', cell: checks },
    {
      key: 'waiting',
      header: 'Received',
      cell: (f) => (
        <div className="text-sm whitespace-nowrap">
          <p>{formatRelative(f.registered_at)}</p>
          <p className="text-xs text-slate-500">{SOURCE_LABELS[f.source]}</p>
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Pending registrations"
        description="Oldest first. Open a registration to check documents, bank details and duplicates."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Pending registrations' }]}
      />
      <div role="tablist" aria-label="Review stage" className="mb-4 inline-flex rounded-lg bg-slate-100 p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={stage === t.key}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              stage === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
            )}
            onClick={() => {
              setPage(1)
              setParams(t.key === 'approval' ? { stage: 'approval' } : {}, { replace: true })
            }}
          >
            {t.label}
            {t.count !== undefined && <span className="ml-1.5 text-slate-500 tabular-nums">{t.count}</span>}
          </button>
        ))}
      </div>
      <Card>
        <DataTable
          caption={tabs.find((t) => t.key === stage)!.label}
          columns={columns}
          rows={query.data?.items}
          rowKey={(f) => f.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(f) => navigate(`/farmers/${f.id}`)}
          empty={{
            icon: <ClipboardCheck className="size-6" />,
            title: stage === 'approval' ? 'Nothing waiting for approval' : 'Nothing waiting for verification',
            description: 'New registrations will appear here.',
          }}
          mobileCard={(f) => (
            <Link to={`/farmers/${f.id}`} className="block space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-slate-900">{f.full_name}</p>
                <span className="shrink-0 text-xs text-slate-500">{formatRelative(f.registered_at)}</span>
              </div>
              <p className="text-xs text-slate-500">
                {f.application_ref} · {f.village_name}, {f.taluka_name}
              </p>
              {checks(f)}
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={setPage} disabled={query.isFetching} />
      </Card>
    </>
  )
}
