import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Alert, Button, ErrorState, Spinner } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { fetchLogo, useFactoryProfile, useReport } from '../api'
import { ReportTable, SummaryList } from '../components/ReportTable'

const PRINT_ROWS = 1000

/** A print-friendly copy of a report: factory details, filters, summary and up to 1,000 rows. */
export function ReportPrintPage() {
  const key = useParams().key ?? ''
  const [search] = useSearchParams()
  const params = Object.fromEntries(search.entries())
  const user = useCurrentUser()
  const factory = useFactoryProfile()
  const report = useReport(key, { ...params, page: 1, page_size: PRINT_ROWS })
  const [logo, setLogo] = useState<string | null>(null)
  const hasLogo = !!factory.data?.has_logo

  useEffect(() => {
    if (!hasLogo) return
    let url: string | null = null
    void fetchLogo().then((u) => {
      url = u
      setLogo(u)
    })
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [hasLogo])

  const data = report.data?.data
  const total = report.data?.pagination.total ?? 0
  const wide = (data?.columns.length ?? 0) > 7
  const back = `/reports/${key}${search.toString() ? `?${search.toString()}` : ''}`

  if (report.isError) return <ErrorState message={ApiError.from(report.error).message} onRetry={() => report.refetch()} />
  if (!data || factory.isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    )
  }
  const f = factory.data
  return (
    <div>
      {wide && <style>{'@page { size: A4 landscape; margin: 10mm; }'}</style>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to={back} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to the report
        </Link>
        <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
          Print
        </Button>
      </div>
      {total > PRINT_ROWS && (
        <Alert
          tone="warning"
          title={`Only the first ${PRINT_ROWS.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} rows are shown`}
          className="mb-4 print:hidden"
        >
          Narrow the filters, or export the PDF for the complete report.
        </Alert>
      )}
      <article className="receipt rounded-card bg-white p-6 text-slate-900 shadow-sm print:rounded-none print:p-0 print:shadow-none">
        <header className="mb-4 flex items-start gap-4 border-b border-slate-300 pb-3">
          {logo && <img src={logo} alt="" className="size-14 object-contain" />}
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold">{f?.display_name ?? 'SugarCane Connect'}</p>
            {f?.address && <p className="text-sm">{f.address}</p>}
            {(f?.phone || f?.email) && <p className="text-sm">{[f?.phone, f?.email].filter(Boolean).join(' · ')}</p>}
            {f?.gstin && <p className="text-sm">GSTIN {f.gstin}</p>}
          </div>
        </header>
        <h1 className="text-base font-semibold">{data.report.title}</h1>
        <p className="mt-1 text-xs text-slate-600">
          Filters: {data.applied.length ? data.applied.map((a) => `${a.label}: ${a.value}`).join('; ') : 'No filters (all records)'}
        </p>
        <p className="text-xs text-slate-600">Dates: {data.report.date_basis}</p>
        <p className="mb-3 text-xs text-slate-600">
          Generated {formatDateTime(data.generated_at)} by {user.full_name}
        </p>
        <div className="mb-3">
          <SummaryList data={data} />
        </div>
        <ReportTable data={data} dense caption={data.report.title} />
        <p className="mt-3 text-[11px] text-slate-500">Amounts in Indian rupees; weights in quintals. Totals cover every matching record.</p>
      </article>
    </div>
  )
}
