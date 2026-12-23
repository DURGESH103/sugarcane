import { Printer } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { Alert, Button, Card, CardBody, ErrorState, Pagination, PageHeader, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useReport, useReportCatalog } from '../api'
import { ExportMenu } from '../components/ExportMenu'
import { ReportFilters } from '../components/ReportFilters'
import { ReportTable, SummaryList } from '../components/ReportTable'
import { reportParams } from '../format'

/** Filter keys kept in the address bar. `state` only narrows the place lists; it is never sent. */
const URL_KEYS = [
  'date_from',
  'date_to',
  'farmer',
  'state',
  'district',
  'taluka',
  'village',
  'season',
  'variety',
  'delivery_status',
  'payment_status',
  'farmer_status',
  'entry_status',
] as const

export function ReportPage() {
  const key = useParams().key ?? ''
  const navigate = useNavigate()
  const catalog = useReportCatalog()
  const info = catalog.data?.find((r) => r.key === key)
  const f = useUrlFilters(URL_KEYS)
  const allowed = info?.filters.map((x) => x.key) ?? []
  const params = reportParams(allowed, f.values)
  const missing = info?.filters.filter((x) => x.required && !params[x.key]) ?? []
  const report = useReport(key, { ...params, page: f.page }, !!info && missing.length === 0)
  const data = report.data?.data

  if (catalog.isLoading) {
    return (
      <Card className="p-5">
        <Skeleton className="h-6 w-1/3" />
      </Card>
    )
  }
  if (catalog.isError) return <ErrorState message={ApiError.from(catalog.error).message} onRetry={() => catalog.refetch()} />
  if (!info) {
    return (
      <Alert tone="warning" title="Report not available">
        This report does not exist or your role cannot open it.
      </Alert>
    )
  }

  const printQuery = new URLSearchParams(params).toString()
  return (
    <>
      <PageHeader
        title={info.title}
        description={info.description}
        breadcrumbs={[{ label: 'Reports', to: '/reports' }, { label: info.title }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              icon={<Printer className="size-4" />}
              disabled={!data}
              onClick={() => navigate(`/reports/${key}/print${printQuery ? `?${printQuery}` : ''}`)}
            >
              Print
            </Button>
            {info.can_export && <ExportMenu reportKey={key} params={params} disabled={missing.length > 0} />}
          </div>
        }
      />
      <Card className="mb-4">
        <CardBody>
          <ReportFilters report={info} values={f.values} onChange={f.set} onClear={f.clear} active={f.active} />
          <p className="mt-3 text-xs text-slate-500">
            <span className="font-medium text-slate-600">Dates:</span> {info.date_basis}
          </p>
        </CardBody>
      </Card>

      {missing.length > 0 ? (
        <Alert tone="info" title={`Choose a ${missing[0].label.toLowerCase()}`}>
          This report is for one {missing[0].label.toLowerCase()} at a time.
        </Alert>
      ) : report.isError ? (
        <ErrorState message={ApiError.from(report.error).message} onRetry={() => report.refetch()} />
      ) : !data ? (
        <Card>
          <CardBody className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-4" aria-busy={report.isFetching}>
          <SummaryList data={data} />
          <Card>
            <div className="overflow-x-auto">
              <ReportTable data={data} caption={info.title} />
            </div>
            <Pagination meta={report.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={report.isFetching} />
          </Card>
          <p className="text-xs text-slate-400">Generated {formatDateTime(data.generated_at)} from the live records.</p>
        </div>
      )}
    </>
  )
}
