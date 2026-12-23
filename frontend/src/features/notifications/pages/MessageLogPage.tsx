import { RotateCw } from 'lucide-react'
import { Badge, Button, Card, CardBody, DataTable, PageHeader, Pagination, Select, useToast, type BadgeTone, type Column } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useEventSettings, useMessageLog, useRetryMessage, type DeliveryState, type MessageLogItem } from '../settingsApi'

const TONES: Record<DeliveryState, BadgeTone> = { QUEUED: 'info', SENT: 'success', FAILED: 'danger' }
const KEYS = ['status', 'channel', 'event'] as const

/** Every SMS and email the system tried to send for an event, with the provider's answer. */
export function MessageLogPage() {
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const log = useMessageLog({ ...f.query, page: f.page, page_size: 25 })
  const events = useEventSettings()
  const retry = useRetryMessage()

  const columns: Column<MessageLogItem>[] = [
    { key: 'when', header: 'Time', cell: (m) => <span className="whitespace-nowrap">{formatDateTime(m.created_at)}</span> },
    { key: 'event', header: 'Event', cell: (m) => m.event_label },
    {
      key: 'to',
      header: 'To',
      cell: (m) => (
        <span>
          <span className="font-medium text-slate-900">{m.user_name ?? m.destination}</span>
          <span className="block text-xs text-slate-500">
            {m.channel === 'SMS' ? 'SMS' : 'Email'} · {m.destination}
          </span>
        </span>
      ),
    },
    { key: 'message', header: 'Message', cell: (m) => <span className="line-clamp-2 max-w-md text-slate-600">{m.subject || m.body}</span> },
    {
      key: 'status',
      header: 'Status',
      cell: (m) => (
        <span>
          <Badge tone={TONES[m.status]}>{m.status_label}</Badge>
          {m.last_error && <span className="mt-1 block max-w-xs text-xs text-red-700">{m.last_error}</span>}
          <span className="block text-xs text-slate-400">
            {m.attempts} {m.attempts === 1 ? 'try' : 'tries'}
          </span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (m) =>
        m.status === 'FAILED' && (
          <Button
            variant="outline"
            size="sm"
            icon={<RotateCw className="size-4" />}
            loading={retry.isPending && retry.variables === m.id}
            onClick={() =>
              retry.mutate(m.id, {
                onSuccess: (r) => (r.status === 'SENT' ? toast.success('Message sent') : toast.info('Message queued again')),
                onError: (error) => toast.error('Not sent', ApiError.from(error).message),
              })
            }
          >
            Send again
          </Button>
        ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Message log"
        description="SMS and email sent for events. One-time sign-in codes are never stored here."
        breadcrumbs={[{ label: 'Notification settings', to: '/admin/settings/notifications' }, { label: 'Message log' }]}
      />
      <Card className="mb-4">
        <CardBody className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-medium text-slate-600">
            Status
            <Select value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
              <option value="">All</option>
              <option value="QUEUED">Waiting to be sent</option>
              <option value="SENT">Sent</option>
              <option value="FAILED">Failed</option>
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Channel
            <Select value={f.values.channel} onChange={(e) => f.set({ channel: e.target.value })}>
              <option value="">SMS and email</option>
              <option value="SMS">SMS</option>
              <option value="EMAIL">Email</option>
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Event
            <Select value={f.values.event} onChange={(e) => f.set({ event: e.target.value })}>
              <option value="">All events</option>
              {events.data?.map((e) => (
                <option key={e.event} value={e.event}>
                  {e.label}
                </option>
              ))}
            </Select>
          </label>
        </CardBody>
      </Card>
      <Card>
        <DataTable
          columns={columns}
          rows={log.data?.items}
          rowKey={(m) => m.id}
          caption="SMS and email log"
          loading={log.isLoading}
          error={log.isError ? ApiError.from(log.error).message : null}
          onRetry={() => log.refetch()}
          empty={{ title: 'No messages', description: 'SMS and email for events appear here once they are sent.' }}
        />
        <Pagination meta={log.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={log.isFetching} />
      </Card>
    </>
  )
}
