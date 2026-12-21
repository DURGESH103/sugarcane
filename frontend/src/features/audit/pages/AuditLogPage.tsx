import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { Badge, Card, DataTable, Drawer, Input, PageHeader, Pagination, SearchInput, Select, type Column } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatDateTime, formatRelative } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { actionTone } from '../actionTone'
import { useAuditActions, useAuditLogs } from '../api'
import type { AuditEntry, AuditFilters } from '../types'

export function AuditLogPage() {
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search)
  const [filters, setFilters] = useState<AuditFilters>({ page: 1, page_size: 25, action: '', date_from: '', date_to: '' })
  const [selected, setSelected] = useState<AuditEntry | null>(null)
  const actions = useAuditActions()
  const query = useAuditLogs({ ...filters, search: debounced || undefined })

  const columns: Column<AuditEntry>[] = [
    {
      key: 'time',
      header: 'When',
      cell: (e) => (
        <time dateTime={e.created_at} title={formatDateTime(e.created_at)} className="whitespace-nowrap text-slate-600">
          {formatDateTime(e.created_at)}
        </time>
      ),
    },
    { key: 'action', header: 'Action', cell: (e) => <Badge tone={actionTone(e.action)}>{e.action_label}</Badge> },
    { key: 'actor', header: 'By', cell: (e) => <span className="font-medium text-slate-800">{e.actor_label || 'Anonymous'}</span> },
    { key: 'entity', header: 'Record', cell: (e) => <span className="text-slate-600">{e.entity_label || '—'}</span> },
    { key: 'ip', header: 'IP address', cell: (e) => <span className="font-mono text-xs text-slate-500">{e.ip_address ?? '—'}</span> },
  ]

  return (
    <>
      <PageHeader
        title="Audit trail"
        description="Every sign-in and administrative change is recorded here. Entries cannot be edited or deleted."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Audit trail' }]}
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 md:grid-cols-[1fr_220px_160px_160px]">
          <SearchInput
            label="Search audit trail"
            placeholder="Search user, record, IP or request ID"
            value={search}
            onChange={(v) => {
              setSearch(v)
              setFilters((f) => ({ ...f, page: 1 }))
            }}
          />
          <Select aria-label="Filter by action" value={filters.action} onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value, page: 1 }))}>
            <option value="">All actions</option>
            {actions.data?.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            aria-label="From date"
            value={filters.date_from}
            max={filters.date_to || undefined}
            onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value, page: 1 }))}
          />
          <Input
            type="date"
            aria-label="To date"
            value={filters.date_to}
            min={filters.date_from || undefined}
            onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value, page: 1 }))}
          />
        </div>
        <DataTable
          caption="Audit trail"
          columns={columns}
          rows={query.data?.items}
          rowKey={(e) => e.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={setSelected}
          empty={{ icon: <ScrollText className="size-6" />, title: 'No matching entries', description: 'Try widening the date range or clearing filters.' }}
          mobileCard={(e) => (
            <button type="button" onClick={() => setSelected(e)} className="w-full space-y-1.5 text-left">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={actionTone(e.action)}>{e.action_label}</Badge>
                <span className="text-xs text-slate-400">{formatRelative(e.created_at)}</span>
              </div>
              <p className="text-sm text-slate-800">
                <span className="font-medium">{e.actor_label || 'Anonymous'}</span>
                {e.entity_label && e.entity_label !== e.actor_label && <span className="text-slate-500"> → {e.entity_label}</span>}
              </p>
            </button>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} disabled={query.isFetching} />
      </Card>

      <Drawer open={!!selected} onClose={() => setSelected(null)} title="Audit entry" description={selected ? formatDateTime(selected.created_at) : undefined}>
        {selected && (
          <div className="space-y-6">
            <Badge tone={actionTone(selected.action)}>{selected.action_label}</Badge>
            <dl className="divide-y divide-slate-100 text-sm">
              {[
                ['Performed by', selected.actor_label || 'Anonymous'],
                ['Record', selected.entity_label ? `${selected.entity_label} (${selected.entity_type} #${selected.entity_id})` : '—'],
                ['IP address', selected.ip_address ?? '—'],
                ['Device', selected.user_agent || '—'],
                ['Request ID', selected.request_id || '—'],
              ].map(([label, value]) => (
                <div key={label} className="grid grid-cols-[120px_1fr] gap-3 py-2.5">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="break-words text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Details</h3>
              {Object.keys(selected.changes).length === 0 ? (
                <p className="text-sm text-slate-500">No additional details were recorded.</p>
              ) : (
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
                  {JSON.stringify(selected.changes, null, 2)}
                </pre>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}
