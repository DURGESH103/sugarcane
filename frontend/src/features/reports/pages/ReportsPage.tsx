import { BarChart3, ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardHeader, EmptyState, ErrorState, PageHeader, SkeletonText } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { useReportCatalog } from '../api'
import type { ReportInfo } from '../types'

export function ReportsPage() {
  const catalog = useReportCatalog()
  const groups = new Map<string, ReportInfo[]>()
  for (const r of catalog.data ?? []) groups.set(r.group, [...(groups.get(r.group) ?? []), r])

  return (
    <>
      <PageHeader
        title="Reports"
        description="Every report is built from the live records. Filter, check the totals, then export to Excel, CSV or PDF or print."
      />
      {catalog.isLoading && (
        <Card className="p-5">
          <SkeletonText lines={6} />
        </Card>
      )}
      {catalog.isError && <ErrorState message={ApiError.from(catalog.error).message} onRetry={() => catalog.refetch()} />}
      {catalog.data?.length === 0 && (
        <EmptyState
          icon={<BarChart3 className="size-6" />}
          title="No reports for your role"
          description="Ask an administrator if you need access to reports."
        />
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {[...groups].map(([group, reports]) => (
          <Card key={group}>
            <CardHeader title={group} />
            <ul className="divide-y divide-slate-100">
              {reports.map((r) => (
                <li key={r.key}>
                  <Link to={`/reports/${r.key}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-slate-900">{r.title}</span>
                      <span className="mt-0.5 block text-sm text-slate-500">{r.description}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  )
}
