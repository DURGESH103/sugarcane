import { useState } from 'react'
import { Download, X } from 'lucide-react'
import { Button, Card, CardBody, ErrorState, Input, MenuItem, PageHeader, Popover, Select, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { downloadFile } from '@/features/farmers/api'
import { useVarieties } from '@/features/land/api'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useDeliveryReport } from '../api'
import { DELIVERY_STATUS_LABELS, formatQuintals } from '../constants'
import type { DeliveryStatus, ReportGroup } from '../types'

const GROUPS: { value: ReportGroup; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'village', label: 'Village' },
  { value: 'district', label: 'District' },
  { value: 'variety', label: 'Variety' },
  { value: 'transporter', label: 'Transporter' },
  { value: 'farmer', label: 'Farmer' },
  { value: 'status', label: 'Status' },
]
const STATUSES: DeliveryStatus[] = ['REGISTERED', 'ARRIVED', 'ACCEPTED', 'REJECTED', 'CANCELLED']
const KEYS = ['group_by', 'season', 'date_from', 'date_to', 'variety', 'status'] as const
const count = new Intl.NumberFormat('en-IN')

export function DeliveryReportsPage() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const varieties = useVarieties(true)
  const group = (f.values.group_by || 'day') as ReportGroup
  const { group_by: _ignored, ...filters } = f.query
  void _ignored
  const report = useDeliveryReport(group, filters)
  const [exporting, setExporting] = useState(false)
  const r = report.data

  const runExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      await downloadFile('/deliveries/report/export/', { ...filters, group_by: group, file_format: format }, `delivery-report.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  const label = (key: string | number | null, text: string) => (group === 'day' && key ? formatDate(String(key)) : text)

  return (
    <>
      <PageHeader
        title="Delivery reports"
        description="Delivery counts and accepted weight, grouped the way you need. Accepted weight comes from completed weighments."
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'Reports' }]}
        actions={
          hasPermission(PERMISSIONS.DELIVERIES_EXPORT) && (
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
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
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
            From
            <Input type="date" value={f.values.date_from} onChange={(e) => f.set({ date_from: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            To
            <Input type="date" value={f.values.date_to} onChange={(e) => f.set({ date_to: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Variety
            <Select value={f.values.variety} onChange={(e) => f.set({ variety: e.target.value })}>
              <option value="">All varieties</option>
              {varieties.data?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Status
            <Select value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
              <option value="">All statuses</option>
              <option value="REGISTERED,ARRIVED,ACCEPTED,REJECTED">All except cancelled</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {DELIVERY_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </label>
          {f.active > 0 && (
            <div className="sm:col-span-2 lg:col-span-6">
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
          <CardBody className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <caption className="sr-only">Delivery report by {group}</caption>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500 uppercase">
                  <th scope="col" className="px-5 py-3 text-left font-semibold">
                    {GROUPS.find((g) => g.value === group)?.label}
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Deliveries
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Farmers
                  </th>
                  {STATUSES.map((s) => (
                    <th key={s} scope="col" className="px-3 py-3 text-right font-semibold">
                      {DELIVERY_STATUS_LABELS[s]}
                    </th>
                  ))}
                  <th scope="col" className="px-5 py-3 text-right font-semibold">
                    Accepted
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-5 py-10 text-center text-slate-500">
                      No deliveries match these filters.
                    </td>
                  </tr>
                )}
                {r.rows.map((row) => (
                  <tr key={String(row.key)} className="hover:bg-slate-50/50">
                    <th scope="row" className="px-5 py-2.5 text-left font-medium text-slate-800">
                      {label(row.key, row.label)}
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count.format(row.deliveries)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{count.format(row.farmers)}</td>
                    {STATUSES.map((s) => (
                      <td key={s} className="px-3 py-2.5 text-right text-slate-600 tabular-nums">
                        {row.by_status[s] ? count.format(row.by_status[s]) : '·'}
                      </td>
                    ))}
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatQuintals(row.accepted_weight_kg)}</td>
                  </tr>
                ))}
              </tbody>
              {r.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-semibold text-slate-900">
                    <th scope="row" className="px-5 py-3 text-left">
                      Total
                    </th>
                    <td className="px-3 py-3 text-right tabular-nums">{count.format(r.totals.deliveries)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{count.format(r.totals.farmers)}</td>
                    {STATUSES.map((s) => (
                      <td key={s} className="px-3 py-3 text-right tabular-nums">
                        {count.format(r.totals.by_status[s] ?? 0)}
                      </td>
                    ))}
                    <td className="px-5 py-3 text-right tabular-nums">{formatQuintals(r.totals.accepted_weight_kg)}</td>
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
