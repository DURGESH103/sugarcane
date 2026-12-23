import { useState } from 'react'
import { Download, X } from 'lucide-react'
import { Button, Card, CardBody, ErrorState, Input, MenuItem, PageHeader, Popover, Select, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { downloadFile } from '@/features/farmers/api'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useDevices, useWeighReport } from '../api'
import { formatKg, kgToQuintals } from '../constants'
import type { WeighReportGroup } from '../types'

const GROUPS: { value: WeighReportGroup; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'device', label: 'Weighbridge' },
  { value: 'operator', label: 'Operator' },
  { value: 'variety', label: 'Variety' },
]
const KEYS = ['group_by', 'season', 'device', 'date_from', 'date_to'] as const
const count = new Intl.NumberFormat('en-IN')

export function WeighbridgeReportsPage() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const devices = useDevices()
  const group = (f.values.group_by || 'day') as WeighReportGroup
  const filters = { season: f.query.season, device: f.query.device, date_from: f.query.date_from, date_to: f.query.date_to }
  const report = useWeighReport(group, filters)
  const [exporting, setExporting] = useState(false)
  const r = report.data

  const runExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      await downloadFile('/weighments/report/export/', { ...filters, group_by: group, file_format: format }, `weighbridge-report.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Weighbridge reports"
        description="Completed weighments, with how many were entered manually or corrected."
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Reports' }]}
        actions={
          hasPermission(PERMISSIONS.WEIGHBRIDGE_EXPORT) && (
            <Popover
              label="Export report"
              panelClassName="w-56"
              trigger={(props) => (
                <Button {...props} variant="outline" icon={<Download className="size-4" />} loading={exporting}>
                  Export
                </Button>
              )}
            >
              {(close) => (
                <div className="py-1">
                  {(['xlsx', 'csv'] as const).map((format) => (
                    <MenuItem
                      key={format}
                      onSelect={() => {
                        close()
                        void runExport(format)
                      }}
                    >
                      {format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'}
                    </MenuItem>
                  ))}
                </div>
              )}
            </Popover>
          )
        }
      />
      <Card className="mb-6">
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <label className="text-xs font-medium text-slate-600">
            Group by
            <Select value={group} onChange={(e) => f.set({ group_by: e.target.value === 'day' ? '' : e.target.value })}>
              {GROUPS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Season
            <Select value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
              <option value="">All seasons</option>
              {seasons.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Weighbridge
            <Select value={f.values.device} onChange={(e) => f.set({ device: e.target.value })}>
              <option value="">All</option>
              {devices.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            From
            <Input type="date" value={f.values.date_from} onChange={(e) => f.set({ date_from: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            To
            <Input type="date" value={f.values.date_to} onChange={(e) => f.set({ date_to: e.target.value })} />
          </label>
          {f.active > 0 && (
            <div className="sm:col-span-2 lg:col-span-5">
              <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={f.clear}>
                Reset
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        {report.isError ? (
          <ErrorState message={ApiError.from(report.error).message} onRetry={() => report.refetch()} />
        ) : !r ? (
          <CardBody>
            <Skeleton className="h-24 w-full" />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">Weighbridge report by {group}</caption>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3 text-left font-semibold">
                    {GROUPS.find((g) => g.value === group)?.label}
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Weighments
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Gross
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Tare
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Net
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Manual
                  </th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    Corrected
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                      No completed weighments match these filters.
                    </td>
                  </tr>
                )}
                {r.rows.map((row) => (
                  <tr key={String(row.key)}>
                    <th scope="row" className="px-5 py-2.5 text-left font-medium text-slate-800">
                      {group === 'day' && row.key ? formatDate(String(row.key)) : row.label}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count.format(row.weighments)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatKg(row.gross_kg)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatKg(row.tare_kg)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{kgToQuintals(row.net_kg)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{row.manual || '·'}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{row.corrected || '·'}</td>
                  </tr>
                ))}
              </tbody>
              {r.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-semibold">
                    <th scope="row" className="px-5 py-3 text-left">
                      Total
                    </th>
                    <td className="px-3 py-3 text-right tabular-nums">{count.format(r.totals.weighments)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatKg(r.totals.gross_kg)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatKg(r.totals.tare_kg)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{kgToQuintals(r.totals.net_kg)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{r.totals.manual}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{r.totals.corrected}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
