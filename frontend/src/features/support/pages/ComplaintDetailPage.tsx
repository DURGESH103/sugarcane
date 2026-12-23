import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Send } from 'lucide-react'
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  EmptyState,
  ErrorState,
  FormField,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  Button,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDateTime, maskMobile } from '@/lib/format'
import { staffAttachmentUrl, useComplaint, useComplaintSummary, useUpdateComplaint } from '../api'
import { AttachmentsPicker } from '../components/AttachmentsPicker'
import { ComplaintStatusBadge } from '../components/ComplaintStatusBadge'
import { ComplaintThread } from '../components/ComplaintThread'
import type { ComplaintDetail, ComplaintStatus } from '../types'

export function ComplaintDetailPage() {
  const id = Number(useParams().id)
  const query = useComplaint(id)
  const { hasPermission } = useAuth()
  return (
    <>
      <PageHeader title={query.data?.subject ?? 'Complaint'} breadcrumbs={[{ label: 'Complaints', to: '/support' }, { label: query.data?.number ?? '…' }]} />
      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        ApiError.from(query.error).status === 404 ? (
          <Card>
            <EmptyState title="Complaint not found" />
          </Card>
        ) : (
          <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
        )
      ) : (
        query.data && (
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="space-y-4">
              <ComplaintThread complaint={query.data} reader="staff" fileUrl={(a) => staffAttachmentUrl(query.data.id, a)} />
              {hasPermission(PERMISSIONS.COMPLAINTS_MANAGE) ? (
                query.data.status === 'CLOSED' ? (
                  <Alert tone="info">This complaint is closed. Set it to open again below to reply.</Alert>
                ) : null
              ) : (
                <Alert tone="info">You can read complaints but not answer them.</Alert>
              )}
              {hasPermission(PERMISSIONS.COMPLAINTS_MANAGE) && <Composer complaint={query.data} />}
            </div>
            <Facts complaint={query.data} />
          </div>
        )
      )}
    </>
  )
}

function Facts({ complaint: c }: { complaint: ComplaintDetail }) {
  return (
    <Card className="h-fit">
      <CardHeader title={<span className="font-mono">{c.number}</span>} actions={<ComplaintStatusBadge status={c.status} />} />
      <CardBody>
        <dl className="space-y-3 text-sm">
          <Fact label="Farmer">
            {c.farmer && (
              <>
                <Link to={`/farmers/${c.farmer.id}`} className="font-medium text-brand-700 hover:underline">
                  {c.farmer.full_name}
                </Link>
                <span className="block text-slate-500">
                  {c.farmer.farmer_code ?? 'No farmer ID'} · {maskMobile(c.farmer.mobile)} · {c.farmer.village_name}
                </span>
              </>
            )}
          </Fact>
          <Fact label="Category">{c.category_label}</Fact>
          {c.delivery && (
            <Fact label="Delivery">
              <Link to={`/deliveries/${c.delivery}`} className="font-mono text-brand-700 hover:underline">
                {c.delivery_number}
              </Link>
            </Fact>
          )}
          {c.payment && (
            <Fact label="Payment">
              <Link to={`/finance/payments/${c.payment}`} className="font-mono text-brand-700 hover:underline">
                {c.payment_number}
              </Link>
            </Fact>
          )}
          <Fact label="Handled by">{c.assigned_to_name || 'Not assigned'}</Fact>
          <Fact label="Raised">{formatDateTime(c.created_at)}</Fact>
          {c.resolved_at && <Fact label="Resolved">{formatDateTime(c.resolved_at)}</Fact>}
          {c.closed_at && <Fact label="Closed">{formatDateTime(c.closed_at)}</Fact>}
          {c.reopen_count > 0 && <Fact label="Reopened">{c.reopen_count} time(s) by the farmer</Fact>}
        </dl>
      </CardBody>
    </Card>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{children}</dd>
    </div>
  )
}

const NEXT_STATUS: Record<ComplaintStatus, { value: ComplaintStatus; label: string }[]> = {
  OPEN: [
    { value: 'IN_PROGRESS', label: 'In progress' },
    { value: 'RESOLVED', label: 'Resolved (needs a reply)' },
    { value: 'CLOSED', label: 'Closed' },
  ],
  IN_PROGRESS: [
    { value: 'OPEN', label: 'Open' },
    { value: 'RESOLVED', label: 'Resolved (needs a reply)' },
    { value: 'CLOSED', label: 'Closed' },
  ],
  RESOLVED: [
    { value: 'IN_PROGRESS', label: 'In progress' },
    { value: 'CLOSED', label: 'Closed' },
  ],
  CLOSED: [{ value: 'OPEN', label: 'Open again' }],
}

function Composer({ complaint }: { complaint: ComplaintDetail }) {
  const toast = useToast()
  const update = useUpdateComplaint(complaint.id)
  const handlers = useComplaintSummary().data?.handlers ?? []
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [status, setStatus] = useState<ComplaintStatus | ''>('')
  const [assignTo, setAssignTo] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const closed = complaint.status === 'CLOSED'

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (status === 'RESOLVED' && (!body.trim() || internal)) {
      setError('Write a reply to the farmer explaining what was done before marking it resolved.')
      return
    }
    if (!body.trim() && !files.length && !status && !assignTo) {
      setError('Write a reply, change the status or assign it.')
      return
    }
    try {
      await update.mutateAsync({ body: body.trim(), internal, status: status || null, assign_to: assignTo ? Number(assignTo) : null, files })
      toast.success(internal ? 'Internal note saved' : status === 'RESOLVED' ? 'Resolved; the farmer gets an SMS' : 'Saved')
      setBody('')
      setFiles([])
      setStatus('')
      setAssignTo('')
      setInternal(false)
    } catch (err) {
      const apiError = ApiError.from(err)
      setError(Object.values(apiError.fields)[0]?.[0] ?? apiError.message)
    }
  }

  return (
    <Card>
      <CardBody>
        <form onSubmit={submit} noValidate className="space-y-4" aria-label="Answer the complaint">
          {error && <Alert tone="danger">{error}</Alert>}
          {!closed && (
            <>
              <FormField
                id="staff-body"
                label={internal ? 'Internal note' : 'Reply to the farmer'}
                hint={internal ? 'Only staff see this.' : 'The farmer sees this and gets a notification.'}
              >
                <Textarea id="staff-body" rows={4} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby="staff-body-hint" />
              </FormField>
              <Checkbox
                id="staff-internal"
                label="Internal note (not shown to the farmer)"
                checked={internal}
                onChange={(e) => setInternal(e.target.checked)}
              />
              <AttachmentsPicker value={files} onChange={setFiles} disabled={update.isPending} />
            </>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="staff-status" label="Change status">
              <Select id="staff-status" value={status} onChange={(e) => setStatus(e.target.value as ComplaintStatus | '')}>
                <option value="">Keep as {complaint.status_label.toLowerCase()}</option>
                {NEXT_STATUS[complaint.status].map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
            {!closed && (
              <FormField id="staff-assign" label="Assign to">
                <Select id="staff-assign" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
                  <option value="">{complaint.assigned_to_name ? `Keep ${complaint.assigned_to_name}` : 'Keep not assigned'}</option>
                  {handlers.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </Select>
              </FormField>
            )}
          </div>
          <div className="flex justify-end">
            <Button type="submit" icon={<Send className="size-4" />} loading={update.isPending}>
              {internal ? 'Save note' : 'Send'}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}
