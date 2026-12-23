import { useState } from 'react'
import { Upload } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Badge, Button, Card, CardBody, CardHeader, DataTable, PageHeader, Pagination, useToast, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { usePayments, useResultFile } from '../api'
import { formatRupees } from '../money'
import type { PaymentListItem, ResultFileReport } from '../types'

export function ReconciliationPage() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<'UNRECONCILED' | 'MISMATCH' | 'MATCHED'>('UNRECONCILED')
  const list = usePayments({ status: 'PAID', reconciliation_status: status, page, page_size: 20 })
  const upload = useResultFile()
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<ResultFileReport | null>(null)
  const canReconcile = hasPermission(PERMISSIONS.FINANCE_RECONCILE)

  const run = async (commit: boolean) => {
    if (!file) return
    try {
      const result = await upload.mutateAsync({ file, commit })
      setReport(result)
      if (commit) toast.success('Bank results applied', `${result.actions} payment(s) updated; ${result.problems} row(s) need checking.`)
    } catch (error) {
      toast.error('Could not read the file', ApiError.from(error).message)
    }
  }

  const columns: Column<PaymentListItem>[] = [
    {
      key: 'n',
      header: 'Payment',
      cell: (p) => (
        <Link to={`/finance/payments/${p.id}`} className="font-mono text-sm font-medium hover:text-brand-700">
          {p.number}
        </Link>
      ),
    },
    { key: 'f', header: 'Farmer', cell: (p) => p.farmer.full_name },
    { key: 'a', header: 'Amount', className: 'text-right tabular-nums', headerClassName: 'text-right', cell: (p) => formatRupees(p.amount) },
    {
      key: 'r',
      header: 'Bank reference',
      cell: (p) => (
        <span className="font-mono text-xs">
          {p.bank_reference} · {formatDate(p.paid_on)}
        </span>
      ),
    },
    {
      key: 's',
      header: 'Status',
      cell: (p) => (
        <Badge tone={p.reconciliation_status === 'MATCHED' ? 'success' : p.reconciliation_status === 'MISMATCH' ? 'danger' : 'neutral'}>
          {p.reconciliation_label}
        </Badge>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Reconciliation"
        description="Match payments with what the bank reports. Differences are flagged for checking, never adjusted automatically."
        breadcrumbs={[{ label: 'Finance', to: '/finance' }, { label: 'Reconciliation' }]}
      />
      {canReconcile && (
        <Card className="mb-6">
          <CardHeader
            title="Bank result file"
            description="CSV with the columns payment_number, status (PAID or FAILED), amount, bank_reference, paid_on, reason."
          />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Bank result file"
                className="text-sm"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  setReport(null)
                }}
              />
              <Button variant="outline" icon={<Upload className="size-4" />} disabled={!file} loading={upload.isPending && !report} onClick={() => run(false)}>
                Check file
              </Button>
              {report && !report.committed && report.actions > 0 && (
                <Button loading={upload.isPending} onClick={() => run(true)}>
                  Apply {report.actions} result(s)
                </Button>
              )}
            </div>
            {report && (
              <>
                <Alert tone={report.problems ? 'warning' : 'success'}>
                  {report.committed ? 'Applied.' : 'Nothing has changed yet.'} {report.actions} row(s) {report.committed ? 'applied' : 'can be applied'};{' '}
                  {report.problems} row(s) need checking.
                </Alert>
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-2">Line</th>
                        <th className="px-3 py-2">Payment</th>
                        <th className="px-3 py-2">Bank status</th>
                        <th className="px-3 py-2">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.rows.map((r) => (
                        <tr key={r.line}>
                          <td className="px-3 py-2 tabular-nums">{r.line}</td>
                          <td className="px-3 py-2 font-mono">{r.payment_number}</td>
                          <td className="px-3 py-2">{r.status}</td>
                          <td className={`px-3 py-2 ${r.problem ? 'text-red-700' : 'text-emerald-800'}`}>{r.problem || r.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      )}
      <Card>
        <div role="tablist" aria-label="Reconciliation status" className="flex gap-1 border-b border-slate-100 p-4">
          {(['UNRECONCILED', 'MISMATCH', 'MATCHED'] as const).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={status === s}
              onClick={() => (setStatus(s), setPage(1))}
              className={`rounded-lg px-3 py-1.5 text-sm ${status === s ? 'bg-brand-50 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {{ UNRECONCILED: 'Not reconciled', MISMATCH: 'Not matching', MATCHED: 'Matched' }[s]}
            </button>
          ))}
        </div>
        <DataTable
          caption="Paid payments"
          columns={columns}
          rows={list.data?.items}
          rowKey={(p) => p.id}
          loading={list.isLoading}
          error={list.isError ? ApiError.from(list.error).message : null}
          onRetry={() => list.refetch()}
          empty={{ title: 'Nothing here' }}
        />
        <Pagination meta={list.data?.pagination} onPageChange={setPage} />
      </Card>
    </>
  )
}
