import { useState } from 'react'
import { Download, Plus, Truck, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Button, Card, DataTable, Input, MenuItem, PageHeader, Pagination, Popover, SearchInput, Select, useToast, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { downloadFile } from '@/features/farmers/api'
import { useVarieties } from '@/features/land/api'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useDeliveries } from '../api'
import { DELIVERY_STATUS_LABELS, WEIGHMENT_LABELS, displayRegistration, formatQuintals } from '../constants'
import { DeliveryStatusBadge, WeighmentBadge } from '../components/DeliveryStatusBadge'
import type { DeliveryListItem, DeliveryStatus, WeighmentStatus } from '../types'

const timeOnly = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' })
const DELIVERY_FILTER_KEYS = [
  'search',
  'season',
  'status',
  'weighment_status',
  'variety',
  'date_from',
  'date_to',
  'farmer',
  'vehicle',
  'transporter',
  'village',
  'crop',
] as const

export function DeliveryListPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const f = useUrlFilters(DELIVERY_FILTER_KEYS)
  const seasons = useSeasons()
  const varieties = useVarieties(true)
  const query = useDeliveries({ ...f.query, page: f.page, page_size: 20 })
  const [exporting, setExporting] = useState(false)
  const filtered = f.active > 0 || !!f.values.search
  const scoped = f.values.farmer || f.values.vehicle || f.values.transporter || f.values.village || f.values.crop

  const runExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      await downloadFile('/deliveries/export/', { ...f.query, file_format: format }, `deliveries.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  const columns: Column<DeliveryListItem>[] = [
    {
      key: 'number',
      header: 'Delivery',
      cell: (d) => (
        <div>
          <Link to={`/deliveries/${d.id}`} className="font-mono text-sm font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
            {d.delivery_number}
          </Link>
          <p className="text-xs text-slate-500">{d.slip_number ? `Slip ${d.slip_number}` : d.season.name}</p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (d) => (
        <div>
          <p className="text-slate-800">{d.farmer.full_name}</p>
          <p className="text-xs text-slate-500">
            {d.farmer.farmer_code} · {d.farmer.village_name}
          </p>
        </div>
      ),
    },
    { key: 'variety', header: 'Variety', cell: (d) => d.variety.code },
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (d) =>
        d.vehicle ? (
          <div>
            <p className="font-mono text-sm whitespace-nowrap">{displayRegistration(d.vehicle.registration_number)}</p>
            {d.transporter && <p className="text-xs text-slate-500">{d.transporter.name}</p>}
          </div>
        ) : (
          <span className="text-xs text-amber-700">Not assigned</span>
        ),
    },
    {
      key: 'when',
      header: 'Date',
      cell: (d) => (
        <div className="text-sm whitespace-nowrap">
          <p>{formatDate(d.delivery_date)}</p>
          {d.arrived_at && <p className="text-xs text-slate-500">Arrived {timeOnly.format(new Date(d.arrived_at))}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (d) => (
        <div className="space-y-1">
          <DeliveryStatusBadge status={d.status} />
          {(d.status === 'ARRIVED' || d.status === 'ACCEPTED') && <WeighmentBadge status={d.weighment_status} />}
        </div>
      ),
    },
    {
      key: 'weight',
      header: 'Accepted',
      className: 'text-right tabular-nums',
      headerClassName: 'text-right',
      cell: (d) => formatQuintals(d.accepted_weight_kg),
    },
  ]

  return (
    <>
      <PageHeader
        title="Deliveries"
        description="Every cane delivery. Cancelled and rejected deliveries stay in the history."
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'All deliveries' }]}
        actions={
          <>
            {hasPermission(PERMISSIONS.DELIVERIES_EXPORT) && (
              <Popover
                label="Export deliveries"
                panelClassName="w-56"
                trigger={(props) => (
                  <Button {...props} variant="outline" icon={<Download className="size-4" />} loading={exporting}>
                    Export
                  </Button>
                )}
              >
                {(close) => (
                  <div className="py-1">
                    <p className="px-3 pt-1 pb-2 text-xs text-slate-500">Exports the list with the current filters.</p>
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
            )}
            {hasPermission(PERMISSIONS.DELIVERIES_CREATE) && (
              <Button icon={<Plus className="size-4" />} onClick={() => navigate('/deliveries/new')}>
                New delivery
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_150px_170px_170px]">
            <SearchInput label="Search deliveries" placeholder="Delivery ID, slip, farmer, vehicle number" value={f.search} onChange={f.setSearch} />
            <Select aria-label="Season" value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
              <option value="">All seasons</option>
              {seasons.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Status" value={f.values.status} onChange={(e) => f.set({ status: e.target.value })}>
              <option value="">Any status</option>
              <option value="REGISTERED,ARRIVED">Open (not finished)</option>
              {(Object.keys(DELIVERY_STATUS_LABELS) as DeliveryStatus[]).map((s) => (
                <option key={s} value={s}>
                  {DELIVERY_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select aria-label="Weighment" value={f.values.weighment_status} onChange={(e) => f.set({ weighment_status: e.target.value })}>
              <option value="">Any weighment</option>
              {(Object.keys(WEIGHMENT_LABELS) as WeighmentStatus[]).map((s) => (
                <option key={s} value={s}>
                  {WEIGHMENT_LABELS[s]}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-[150px_auto_auto_1fr] sm:items-end">
            <Select aria-label="Variety" value={f.values.variety} onChange={(e) => f.set({ variety: e.target.value })}>
              <option value="">Any variety</option>
              {varieties.data?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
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
              {(filtered || scoped) && (
                <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={f.clear}>
                  Clear filters
                </Button>
              )}
            </div>
          </div>
        </div>
        <DataTable
          caption="Deliveries"
          columns={columns}
          rows={query.data?.items}
          rowKey={(d) => d.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(d) => navigate(`/deliveries/${d.id}`)}
          empty={{
            icon: <Truck className="size-6" />,
            title: filtered || scoped ? 'No deliveries match your filters' : 'No deliveries yet',
            description: filtered || scoped ? 'Try a different search or clear the filters.' : 'Deliveries appear here once registered at the gate.',
          }}
          mobileCard={(d) => (
            <Link to={`/deliveries/${d.id}`} className="block space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-sm font-medium text-slate-900">{d.delivery_number}</p>
                <DeliveryStatusBadge status={d.status} />
              </div>
              <p className="text-sm text-slate-700">
                {d.farmer.full_name} · {d.variety.code}
              </p>
              <p className="text-xs text-slate-500">
                {formatDate(d.delivery_date)} · {d.vehicle ? displayRegistration(d.vehicle.registration_number) : 'No vehicle'}
                {d.accepted_weight_kg ? ` · ${formatQuintals(d.accepted_weight_kg)}` : ''}
              </p>
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
    </>
  )
}
