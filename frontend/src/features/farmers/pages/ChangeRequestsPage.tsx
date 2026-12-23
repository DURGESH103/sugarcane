import { useState } from 'react'
import { Link } from 'react-router'
import { Check, FileText, FilePenLine, X } from 'lucide-react'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Pagination, ReasonDialog, SearchInput, Select, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDateTime, maskMobile } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { documentFileUrl, useChangeRequests, useDecideChangeRequest } from '../api'
import { ChangeSummary } from '../components/ChangeSummary'
import { DocumentViewer } from '../components/DocumentViewer'
import { CHANGE_STATUS_TONES } from '../constants'
import type { ChangeRequest, ChangeRequestStatus } from '../types'

const STATUS_OPTIONS: { value: ChangeRequestStatus | ''; label: string }[] = [
  { value: 'PENDING', label: 'Waiting for review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Withdrawn' },
  { value: '', label: 'All' },
]

/** Farmers' requests to change verified details. Approving applies the change through the normal farmer update. */
export function ChangeRequestsPage() {
  const { hasPermission } = useAuth()
  const canDecide = hasPermission(PERMISSIONS.FARMERS_UPDATE)
  const toast = useToast()
  const [status, setStatus] = useState<ChangeRequestStatus | ''>('PENDING')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const debounced = useDebounced(search, 300)
  const query = useChangeRequests({ status: status || undefined, search: debounced || undefined, page })
  const decide = useDecideChangeRequest()
  const [acting, setActing] = useState<{ request: ChangeRequest; decision: 'approve' | 'reject' } | null>(null)
  const [viewing, setViewing] = useState<ChangeRequest | null>(null)

  return (
    <>
      <PageHeader
        title="Profile change requests"
        description="Farmers ask here to correct their name, mobile, address or bank account. Check the proof before approving."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Change requests' }]}
      />
      <Card className="mb-4">
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_220px]">
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="Search by request number, farmer name, ID or mobile"
            label="Search change requests"
          />
          <Select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ChangeRequestStatus | '')
              setPage(1)
            }}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.label} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {query.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
      ) : !query.data?.items.length ? (
        <Card>
          <EmptyState icon={<FilePenLine className="size-6" />} title={status === 'PENDING' ? 'Nothing waiting for review' : 'No requests found'} />
        </Card>
      ) : (
        <ul className="space-y-4">
          {query.data.items.map((r) => (
            <li key={r.id}>
              <Card className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">
                      {r.farmer && (
                        <Link to={`/farmers/${r.farmer.id}`} className="hover:underline">
                          {r.farmer.full_name}
                        </Link>
                      )}{' '}
                      <span className="font-mono text-sm text-slate-500">{r.farmer?.farmer_code ?? ''}</span>
                    </p>
                    <p className="text-sm text-slate-500">
                      <span className="font-mono">{r.number}</span> · {maskMobile(r.farmer?.mobile)} · {formatDateTime(r.created_at)}
                    </p>
                  </div>
                  <Badge tone={CHANGE_STATUS_TONES[r.status]}>{r.status_label}</Badge>
                </div>
                <ChangeSummary request={r} />
                <p className="text-sm text-slate-700">
                  <span className="text-slate-500">Farmer's reason:</span> {r.reason}
                </p>
                {r.decision_remarks && (
                  <p className="text-sm text-slate-700">
                    <span className="text-slate-500">Decision{r.decided_by_name ? ` by ${r.decided_by_name}` : ''}:</span> {r.decision_remarks}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {r.document_id && r.farmer && (
                    <Button variant="outline" size="sm" icon={<FileText className="size-4" />} onClick={() => setViewing(r)}>
                      Supporting document
                    </Button>
                  )}
                  {r.bank_details.last4 && !r.document_id && <Badge tone="warning">Bank change without proof attached</Badge>}
                  {canDecide && r.status === 'PENDING' && (
                    <>
                      <Button size="sm" icon={<Check className="size-4" />} onClick={() => setActing({ request: r, decision: 'approve' })}>
                        Approve and apply
                      </Button>
                      <Button variant="danger" size="sm" icon={<X className="size-4" />} onClick={() => setActing({ request: r, decision: 'reject' })}>
                        Reject
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={query.data?.pagination} onPageChange={setPage} disabled={query.isFetching} />

      <ReasonDialog
        open={!!acting}
        onClose={() => setActing(null)}
        title={acting?.decision === 'approve' ? `Approve ${acting.request.number}` : `Reject ${acting?.request.number ?? ''}`}
        description={
          acting?.decision === 'approve'
            ? acting.request.bank_details.last4
              ? 'The farmer record is updated now. The new bank account must be verified again before payments go to it.'
              : 'The farmer record is updated now and the farmer gets an SMS.'
            : 'The farmer sees the reason and gets an SMS.'
        }
        requireText={acting?.decision === 'reject'}
        label={acting?.decision === 'reject' ? 'Reason shown to the farmer' : 'Remarks'}
        confirmLabel={acting?.decision === 'approve' ? 'Approve and apply' : 'Reject'}
        tone={acting?.decision === 'reject' ? 'danger' : 'primary'}
        onConfirm={async (text) => {
          if (!acting) return
          await decide.mutateAsync({ id: acting.request.id, decision: acting.decision, text })
          toast.success(acting.decision === 'approve' ? 'Change applied' : 'Request rejected')
        }}
      />
      <DocumentViewer
        url={viewing?.farmer && viewing.document_id ? documentFileUrl(viewing.farmer.id, viewing.document_id) : null}
        title={`Supporting document · ${viewing?.number ?? ''}`}
        onClose={() => setViewing(null)}
      />
    </>
  )
}
