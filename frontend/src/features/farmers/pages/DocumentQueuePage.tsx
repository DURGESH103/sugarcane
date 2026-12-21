import { useState } from 'react'
import { Eye, FileSearch } from 'lucide-react'
import { Link } from 'react-router'
import { Button, Card, DataTable, PageHeader, Pagination, Select, type Column } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { useDocumentQueue } from '../api'
import { DocumentStatusBadge } from '../components/FarmerStatusBadge'
import { ReviewDocumentDialog } from '../components/ReviewDocumentDialog'
import { DOCUMENT_LABELS, DOCUMENT_TYPES } from '../constants'
import type { DocumentStatus, DocumentType, QueuedDocument } from '../types'
import { formatBytes } from '../upload'

const TABS: { key: DocumentStatus; label: string }[] = [
  { key: 'PENDING', label: 'To review' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'VERIFIED', label: 'Verified' },
]

export function DocumentQueuePage() {
  const [status, setStatus] = useState<DocumentStatus>('PENDING')
  const [docType, setDocType] = useState<DocumentType | ''>('')
  const [page, setPage] = useState(1)
  const [viewing, setViewing] = useState<QueuedDocument | null>(null)
  const query = useDocumentQueue({ page, page_size: 20, status, doc_type: docType })

  const columns: Column<QueuedDocument>[] = [
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (d) => (
        <div className="min-w-0">
          <Link to={`/farmers/${d.farmer.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700">
            {d.farmer.full_name}
          </Link>
          <p className="font-mono text-xs text-slate-500">
            {d.farmer.farmer_code ?? d.farmer.application_ref} · {d.farmer.village_name}
          </p>
        </div>
      ),
    },
    {
      key: 'doc',
      header: 'Document',
      cell: (d) => (
        <div className="min-w-0">
          <p className="text-slate-800">{d.doc_type_label}</p>
          <p className="truncate text-xs text-slate-500">
            {d.original_name} · {formatBytes(d.size)}
          </p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (d) => <DocumentStatusBadge status={d.status} /> },
    { key: 'uploaded', header: 'Uploaded', cell: (d) => <span className="whitespace-nowrap text-slate-500">{formatRelative(d.created_at)}</span> },
    {
      key: 'open',
      header: <span className="sr-only">Open</span>,
      className: 'text-right',
      cell: (d) => (
        <Button size="sm" variant={d.status === 'PENDING' ? 'secondary' : 'ghost'} icon={<Eye className="size-4" />} onClick={() => setViewing(d)}>
          {d.status === 'PENDING' ? 'Review' : 'View'}
          <span className="sr-only">
            {' '}
            {d.doc_type_label} of {d.farmer.full_name}
          </span>
        </Button>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Document verification"
        description="Check each document against the registration. Oldest uploads first."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Document verification' }]}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Document status" className="inline-flex rounded-lg bg-slate-100 p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              type="button"
              aria-selected={status === t.key}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium',
                status === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
              onClick={() => {
                setStatus(t.key)
                setPage(1)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Select
          aria-label="Document type"
          className="w-full sm:w-64"
          value={docType}
          onChange={(e) => {
            setDocType(e.target.value as DocumentType | '')
            setPage(1)
          }}
        >
          <option value="">All document types</option>
          {DOCUMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {DOCUMENT_LABELS[t]}
            </option>
          ))}
        </Select>
      </div>
      <Card>
        <DataTable
          caption="Documents"
          columns={columns}
          rows={query.data?.items}
          rowKey={(d) => d.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          empty={{
            icon: <FileSearch className="size-6" />,
            title: status === 'PENDING' ? 'No documents waiting for review' : 'No documents here',
          }}
          mobileCard={(d) => (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-slate-900">{d.farmer.full_name}</p>
                <p className="text-sm text-slate-600">{d.doc_type_label}</p>
                <p className="text-xs text-slate-500">
                  {d.farmer.farmer_code ?? d.farmer.application_ref} · {formatRelative(d.created_at)}
                </p>
              </div>
              {columns[4]!.cell(d)}
            </div>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={setPage} disabled={query.isFetching} />
      </Card>
      <ReviewDocumentDialog
        farmerId={viewing?.farmer.id ?? 0}
        farmerName={viewing?.farmer.full_name ?? ''}
        document={viewing}
        canReview={viewing?.farmer.status !== 'REJECTED'}
        onClose={() => setViewing(null)}
      />
    </>
  )
}
