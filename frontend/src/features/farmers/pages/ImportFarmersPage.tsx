import { useRef, useState } from 'react'
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Button, Card, CardBody, CardHeader, PageHeader, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { downloadFile, useImportFarmers } from '../api'
import type { ImportReport } from '../types'
import { formatBytes } from '../upload'

// Server limit (FARMERS.DOCUMENT_MAX_BYTES also applies to import files).
const MAX_IMPORT_BYTES = 5 * 1024 * 1024

/** Check a file first (nothing is saved), then import it. Every row must be valid: imports are all-or-nothing. */
export function ImportFarmersPage() {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const run = useImportFarmers()
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  const choose = (picked: File | undefined) => {
    setReport(null)
    setError(null)
    if (!picked) return
    if (!/\.(csv|xlsx)$/i.test(picked.name)) {
      setError('Choose a .csv or .xlsx file.')
      return
    }
    if (picked.size > MAX_IMPORT_BYTES) {
      setError(`The file is ${formatBytes(picked.size)}. Split it into files under ${formatBytes(MAX_IMPORT_BYTES)}.`)
      return
    }
    setFile(picked)
  }

  const submit = async (commit: boolean) => {
    if (!file) return
    setError(null)
    try {
      const result = await run.mutateAsync({ file, commit })
      setReport(result)
      if (result.committed) toast.success('Import complete', `${result.imported} farmers were added.`)
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  const reset = () => {
    setFile(null)
    setReport(null)
    setError(null)
    if (input.current) input.current.value = ''
  }

  const template = async (format: 'csv' | 'xlsx') => {
    try {
      await downloadFile('/farmers/import/template/', { file_format: format }, `farmer-import-template.${format}`)
    } catch (err) {
      toast.error('Could not download the template', ApiError.from(err).message)
    }
  }

  return (
    <>
      <PageHeader
        title="Import farmers"
        description="Bring existing grower records into the system from a CSV or Excel file."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Import' }]}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="1. Choose the file" />
            <CardBody className="space-y-4">
              {error && <Alert tone="danger">{error}</Alert>}
              <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-slate-300 p-5 sm:flex-row sm:items-center">
                <FileSpreadsheet className="size-8 text-slate-400" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-sm">
                  {file ? (
                    <>
                      <p className="truncate font-medium text-slate-900">{file.name}</p>
                      <p className="text-slate-500">{formatBytes(file.size)}</p>
                    </>
                  ) : (
                    <p className="text-slate-500">CSV or Excel (.xlsx), up to 2,000 rows.</p>
                  )}
                </div>
                <Button variant="outline" icon={<Upload className="size-4" />} onClick={() => input.current?.click()} disabled={run.isPending}>
                  {file ? 'Choose another' : 'Choose file'}
                </Button>
                <input
                  ref={input}
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  aria-label="Import file"
                  onChange={(e) => choose(e.target.files?.[0])}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => submit(false)} disabled={!file} loading={run.isPending && run.variables?.commit === false}>
                  2. Check the file
                </Button>
                {(file || report) && (
                  <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset} disabled={run.isPending}>
                    Start again
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>

          {report && <ReportCard report={report} onImport={() => submit(true)} importing={run.isPending && run.variables?.commit === true} />}
        </div>

        <Card className="h-fit">
          <CardHeader title="File format" />
          <CardBody className="space-y-3 text-sm text-slate-600">
            <p>Use the template. The first row must hold the column names.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Required: name, father&apos;s/husband&apos;s name, mobile, address, district, taluka, village, PIN code and bank details.</li>
              <li>Villages and talukas must already exist in the location list.</li>
              <li>Leave Farmer ID blank to issue a new one, or fill it to keep the ID from your old records.</li>
              <li>Imported farmers are approved straight away. Their bank details still need verification.</li>
              <li>Do not include Aadhaar numbers.</li>
            </ul>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button variant="outline" size="sm" icon={<Download className="size-4" />} onClick={() => template('xlsx')}>
                Excel template
              </Button>
              <Button variant="outline" size="sm" icon={<Download className="size-4" />} onClick={() => template('csv')}>
                CSV template
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  )
}

function ReportCard({ report, onImport, importing }: { report: ImportReport; onImport: () => void; importing: boolean }) {
  if (report.committed) {
    return (
      <Alert tone="success" title={`${report.imported} farmers imported`}>
        <Link to="/farmers/list?source=IMPORT" className="font-medium underline">
          View imported farmers
        </Link>
      </Alert>
    )
  }
  const ok = report.error_rows === 0 && report.valid_rows > 0
  return (
    <Card>
      <CardHeader
        title="Check result"
        description={`${report.total_rows} rows read · ${report.valid_rows} valid · ${report.error_rows} with problems`}
        actions={
          ok && (
            <Button icon={<CheckCircle2 className="size-4" />} loading={importing} onClick={onImport}>
              3. Import {report.valid_rows} farmers
            </Button>
          )
        }
      />
      {report.total_rows === 0 ? (
        <CardBody>
          <Alert tone="warning">The file has no data rows.</Alert>
        </CardBody>
      ) : ok ? (
        <CardBody className="space-y-3">
          <Alert tone="success">Every row is valid. Nothing has been saved yet.</Alert>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">First rows of the file</caption>
              <thead className="text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">Row</th>
                  <th className="py-2 pr-4">Farmer ID</th>
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Mobile</th>
                  <th className="py-2">Village</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.preview.map((r) => (
                  <tr key={r.row}>
                    <td className="py-2 pr-4 text-slate-500">{r.row}</td>
                    <td className="py-2 pr-4 font-mono">{r.farmer_code ?? 'New'}</td>
                    <td className="py-2 pr-4">{r.full_name}</td>
                    <td className="py-2 pr-4">{r.mobile}</td>
                    <td className="py-2">{r.village}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {report.valid_rows > report.preview.length && <p className="mt-2 text-xs text-slate-500">Showing the first {report.preview.length} rows.</p>}
          </div>
        </CardBody>
      ) : (
        <CardBody className="space-y-3">
          <Alert tone="danger">Fix these problems in the file and check it again. Nothing is imported until every row is valid.</Alert>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Problems found</caption>
              <thead className="sticky top-0 bg-white text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">Row</th>
                  <th className="py-2 pr-4">Column</th>
                  <th className="py-2">Problem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.errors.map((e, i) => (
                  <tr key={`${e.row}-${e.field}-${i}`}>
                    <td className="py-2 pr-4 text-slate-500">{e.row || '—'}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{e.field || '—'}</td>
                    <td className="py-2 text-slate-800">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.errors.length >= 500 && <p className="text-xs text-slate-500">Only the first 500 problems are shown.</p>}
        </CardBody>
      )}
    </Card>
  )
}
