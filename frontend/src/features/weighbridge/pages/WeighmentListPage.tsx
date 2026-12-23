import { useState } from 'react'
import { Download, Scale, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Badge, Button, Card, DataTable, Input, MenuItem, PageHeader, Pagination, Popover, SearchInput, Select, useToast, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { downloadFile } from '@/features/farmers/api'
import { displayRegistration } from '@/features/procurement/constants'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useDevices, useWeighments } from '../api'
import { formatKg, kgToQuintals } from '../constants'
import { WeighmentStatusBadge } from '../components/StatusBadges'
import type { WeighmentListItem } from '../types'

const KEYS = ['search', 'status', 'season', 'device', 'source', 'corrected', 'date_from', 'date_to', 'farmer', 'delivery'] as const

export function WeighmentListPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const devices = useDevices()
  const query = useWeighments({ ...f.query, page: f.page, page_size: 20 })
  const [exporting, setExporting] = useState(false)
  const filtered = f.active > 0 || !!f.values.search

  const runExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      await downloadFile('/weighments/export/', { ...f.query, file_format: format }, `weighments.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  const columns: Column<WeighmentListItem>[] = [
    {
      key: 'slip',
      header: 'Slip',
      cell: (w) => (
        <div>
          <Link
            to={`/weighbridge/records/${w.id}`}
            className="font-mono text-sm font-medium text-slate-900 hover:text-brand-700"
            onClick={(e) => e.stopPropagation()}
          >
            {w.slip_number}
          </Link>
          <p className="text-xs text-slate-500">{w.delivery.delivery_number}</p>
        </div>
      ),
    },
    {
      key: 'vehicle',
      header: 'Vehicle and farmer',
      cell: (w) => (
        <div>
          <p className="font-mono text-sm">{displayRegistration(w.vehicle_number)}</p>
          <p className="text-xs text-slate-500">{w.farmer.full_name}</p>
        </div>
      ),
    },
    { key: 'gross', header: 'Gross', className: 'text-right tabular-nums', headerClassName: 'text-right', cell: (w) => formatKg(w.effective_gross_kg) },
    { key: 'tare', header: 'Tare', className: 'text-right tabular-nums', headerClassName: 'text-right', cell: (w) => formatKg(w.effective_tare_kg) },
    {
      key: 'net',
      header: 'Net',
      className: 'text-right tabular-nums',
      headerClassName: 'text-right',
      cell: (w) => (
        <div>
          <p className="font-semibold">{formatKg(w.net_kg)}</p>
          <p className="text-xs text-slate-500">{w.net_kg ? kgToQuintals(w.net_kg) : ''}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (w) => (
        <div className="flex flex-wrap gap-1">
          <WeighmentStatusBadge status={w.status} />
          {w.has_manual && <Badge tone="warning">Manual</Badge>}
          {w.is_corrected && <Badge tone="accent">Corrected</Badge>}
        </div>
      ),
    },
    {
      key: 'when',
      header: 'Weighed',
      cell: (w) => (
        <div className="text-xs whitespace-nowrap text-slate-600">
          <p>{formatDateTime(w.gross_at)}</p>
          <p>
            {w.gross_device?.code} · {w.gross_operator_name}
          </p>
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Weighments"
        description="Every weighment, including voided ones. Records are never deleted."
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Weighments' }]}
        actions={
          hasPermission(PERMISSIONS.WEIGHBRIDGE_EXPORT) && (
            <Popover
              label="Export weighments"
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
      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_150px_150px_150px]">
            <SearchInput label="Search weighments" placeholder="Slip, delivery, vehicle or farmer" value={f.search} onChange={f.setSearch} />
            <Select aria-label="Status" value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
              <option value="">Any status</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="VOIDED">Voided</option>
            </Select>
            <Select aria-label="Season" value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
              <option value="">All seasons</option>
              {seasons.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Weighbridge" value={f.values.device} onChange={(e) => f.set({ device: e.target.value })}>
              <option value="">All weighbridges</option>
              {devices.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-[150px_150px_auto_auto_1fr] sm:items-end">
            <Select aria-label="Source" value={f.values.source} onChange={(e) => f.set({ source: e.target.value })}>
              <option value="">Any source</option>
              <option value="DEVICE">Weighbridge only</option>
              <option value="MANUAL">Includes manual</option>
            </Select>
            <Select aria-label="Corrected" value={f.values.corrected} onChange={(e) => f.set({ corrected: e.target.value })}>
              <option value="">Corrected or not</option>
              <option value="true">Corrected</option>
              <option value="false">Not corrected</option>
            </Select>
            <label className="text-xs text-slate-500">
              From
              <Input type="date" value={f.values.date_from} onChange={(e) => f.set({ date_from: e.target.value })} />
            </label>
            <label className="text-xs text-slate-500">
              To
              <Input type="date" value={f.values.date_to} onChange={(e) => f.set({ date_to: e.target.value })} />
            </label>
            <div>
              {filtered && (
                <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={f.clear}>
                  Clear filters
                </Button>
              )}
            </div>
          </div>
        </div>
        <DataTable
          caption="Weighments"
          columns={columns}
          rows={query.data?.items}
          rowKey={(w) => w.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(w) => navigate(`/weighbridge/records/${w.id}`)}
          empty={{ icon: <Scale className="size-6" />, title: filtered ? 'No weighments match your filters' : 'No weighments yet' }}
          mobileCard={(w) => (
            <Link to={`/weighbridge/records/${w.id}`} className="block space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-sm font-medium text-slate-900">{w.slip_number}</p>
                <WeighmentStatusBadge status={w.status} />
              </div>
              <p className="text-sm text-slate-700">
                {displayRegistration(w.vehicle_number)} · {w.farmer.full_name}
              </p>
              <p className="text-xs text-slate-500">
                Net {formatKg(w.net_kg)} · {formatDateTime(w.gross_at)}
              </p>
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
    </>
  )
}
