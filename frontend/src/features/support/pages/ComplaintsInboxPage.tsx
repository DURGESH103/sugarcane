import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Inbox } from 'lucide-react'
import { Card, EmptyState, ErrorState, PageHeader, Pagination, SearchInput, Select, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { useComplaintSummary, useComplaints } from '../api'
import { ComplaintStatusBadge } from '../components/ComplaintStatusBadge'
import { COMPLAINT_CATEGORIES } from '../constants'

const STATUS_OPTIONS = [
  { value: 'OPEN_ALL', label: 'Open and in progress' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
  { value: '', label: 'All' },
]

/** Complaints from farmers, newest activity first. */
export function ComplaintsInboxPage() {
  const [status, setStatus] = useState('OPEN_ALL')
  const [category, setCategory] = useState('')
  const [assigned, setAssigned] = useState('')
  const [unread, setUnread] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const debounced = useDebounced(search, 300)
  const summary = useComplaintSummary()
  const query = useComplaints({
    status: status || undefined,
    category: category || undefined,
    assigned: assigned || undefined,
    unread: unread ? '1' : undefined,
    search: debounced || undefined,
    page,
  })
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setPage(1)
    }

  const s = summary.data
  const pick = (next: { status: string; assigned?: string; unread?: boolean }) => {
    setStatus(next.status)
    setAssigned(next.assigned ?? '')
    setUnread(next.unread ?? false)
    setPage(1)
  }
  const chips = [
    { label: 'Open', value: s?.open, on: () => pick({ status: 'OPEN' }) },
    { label: 'In progress', value: s?.in_progress, on: () => pick({ status: 'IN_PROGRESS' }) },
    { label: 'Not assigned', value: s?.unassigned, on: () => pick({ status: 'OPEN_ALL', assigned: 'none' }) },
    { label: 'Assigned to me', value: s?.mine, on: () => pick({ status: 'OPEN_ALL', assigned: 'me' }) },
    { label: 'Farmer replied', value: s?.unread, on: () => pick({ status: 'OPEN_ALL', unread: true }) },
  ]

  return (
    <>
      <PageHeader title="Farmer complaints" description="Answer farmers, keep internal notes, and resolve what they raised from the portal." />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {chips.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={c.on}
            className="rounded-card border border-slate-200 bg-white px-4 py-3 text-left shadow-card hover:bg-slate-50"
          >
            <span className="block text-xs font-medium text-slate-500">{c.label}</span>
            <span className="text-xl font-semibold text-slate-900 tabular-nums">{summary.isLoading ? '…' : (c.value ?? 0)}</span>
          </button>
        ))}
      </div>
      {unread && (
        <p className="mb-3 text-sm text-slate-600">
          Showing complaints with a farmer message not yet read.{' '}
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setUnread(false)}>
            Show all
          </button>
        </p>
      )}
      <Card className="mb-4">
        <div className="grid gap-3 p-4 md:grid-cols-[1fr_200px_180px_160px]">
          <SearchInput value={search} onChange={reset(setSearch)} label="Search complaints" placeholder="Number, subject, farmer name, ID or mobile" />
          <Select aria-label="Status" value={status} onChange={(e) => pick({ status: e.target.value, assigned })}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.label} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select aria-label="Category" value={category} onChange={(e) => reset(setCategory)(e.target.value)}>
            <option value="">All categories</option>
            {COMPLAINT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select aria-label="Assigned" value={assigned} onChange={(e) => reset(setAssigned)(e.target.value)}>
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="none">Not assigned</option>
          </Select>
        </div>
      </Card>
      <Card>
        {query.isLoading ? (
          <div className="p-5">
            <Skeleton className="h-32 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
        ) : !query.data?.items.length ? (
          <EmptyState icon={<Inbox className="size-6" />} title="No complaints here" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {query.data.items.map((c) => (
              <li key={c.id}>
                <Link to={`/support/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className={cn('flex items-center gap-2 text-sm', c.unread_by_staff ? 'font-semibold text-slate-900' : 'font-medium text-slate-800')}>
                      {c.unread_by_staff && <span className="size-2 shrink-0 rounded-full bg-brand-600" role="img" aria-label="New from farmer" />}
                      <span className="truncate">{c.subject}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{c.number}</span> · {c.farmer?.full_name} ({c.farmer?.farmer_code ?? 'no ID'}, {c.farmer?.village_name}) ·{' '}
                      {c.category_label}
                      {c.reopen_count > 0 ? ` · reopened ${c.reopen_count}×` : ''}
                    </p>
                  </div>
                  <div className="hidden text-right text-xs text-slate-500 sm:block">
                    <p>{c.assigned_to_name || 'Not assigned'}</p>
                    <p>{formatRelative(c.last_activity_at)}</p>
                  </div>
                  <ComplaintStatusBadge status={c.status} />
                  <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={query.data?.pagination} onPageChange={setPage} disabled={query.isFetching} />
      </Card>
    </>
  )
}
