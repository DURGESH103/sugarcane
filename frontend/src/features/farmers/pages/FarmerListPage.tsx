import { useEffect, useState } from 'react'
import { AlertTriangle, Download, FileUp, Plus, SlidersHorizontal, Sprout, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  FormField,
  Input,
  MenuItem,
  PageHeader,
  Pagination,
  Popover,
  SearchInput,
  Select,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useDistricts, useStates, useTalukas } from '@/features/locations/api'
import { ApiError } from '@/lib/api'
import { formatDate, maskMobile } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { downloadFile, useFarmers } from '../api'
import { FarmerStatusBadge } from '../components/FarmerStatusBadge'
import { SOURCE_LABELS, STATUS_LABELS } from '../constants'
import { activeFilterCount, exportParams, filtersFromParams, updateParams, type FilterKey } from '../filters'
import type { FarmerListItem, FarmerStatus } from '../types'

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING,VERIFIED', label: 'Awaiting decision' },
  ...(Object.keys(STATUS_LABELS) as FarmerStatus[]).map((s) => ({ value: s, label: STATUS_LABELS[s] })),
]

export function FarmerListPage() {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const filters = filtersFromParams(params)
  const [search, setSearch] = useState(filters.search ?? '')
  const debounced = useDebounced(search)
  const [showFilters, setShowFilters] = useState(() => activeFilterCount(params) > 0)
  const [exporting, setExporting] = useState(false)
  const query = useFarmers(filters)

  const set = (changes: Partial<Record<FilterKey | 'page', string>>) => setParams(updateParams(params, changes), { replace: true })

  useEffect(() => {
    if ((debounced || undefined) !== filters.search) set({ search: debounced })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const states = useStates()
  const home = states.data?.find((s) => s.code === 'MH')
  const districts = useDistricts(home?.id ?? null)
  const talukas = useTalukas(filters.district ? Number(filters.district) : null, true)

  const can = {
    create: hasPermission(PERMISSIONS.FARMERS_CREATE),
    import: hasPermission(PERMISSIONS.FARMERS_IMPORT),
    export: hasPermission(PERMISSIONS.FARMERS_EXPORT),
  }

  const runExport = async (format: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      await downloadFile('/farmers/export/', { ...exportParams(filters), file_format: format }, `farmers.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setExporting(false)
    }
  }

  const filtered = activeFilterCount(params) > 0 || !!filters.search
  const columns: Column<FarmerListItem>[] = [
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (f) => (
        <div className="flex items-center gap-3">
          <Avatar name={f.full_name} size="sm" />
          <div className="min-w-0">
            <Link to={`/farmers/${f.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
              {f.full_name}
            </Link>
            <p className="truncate text-xs text-slate-500">
              {f.relation_type === 'HUSBAND' ? 'W/o' : 'S/o'} {f.relative_name}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'id',
      header: 'Farmer ID',
      cell: (f) =>
        f.farmer_code ? (
          <span className="font-mono text-sm font-medium text-slate-800">{f.farmer_code}</span>
        ) : (
          <span className="font-mono text-xs text-slate-500">{f.application_ref}</span>
        ),
    },
    { key: 'mobile', header: 'Mobile', cell: (f) => <span className="whitespace-nowrap">{maskMobile(f.mobile)}</span> },
    {
      key: 'village',
      header: 'Village',
      cell: (f) => (
        <div className="text-sm">
          <p className="text-slate-800">{f.village_name}</p>
          <p className="text-xs text-slate-500">
            {f.taluka_name}, {f.district_name}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (f) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <FarmerStatusBadge status={f.status} />
          {f.has_possible_duplicates && (
            <Badge tone="danger">
              <AlertTriangle className="size-3" aria-hidden="true" /> Possible duplicate
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'checks',
      header: 'Checks',
      cell: (f) => (
        <div className="space-y-0.5 text-xs">
          <p className={f.bank_verified ? 'text-emerald-700' : 'text-slate-500'}>{f.bank_verified ? 'Bank verified' : 'Bank not verified'}</p>
          <p className={f.pending_documents ? 'text-amber-700' : 'text-slate-500'}>
            {f.pending_documents ? `${f.pending_documents} document${f.pending_documents > 1 ? 's' : ''} to review` : 'No documents waiting'}
          </p>
        </div>
      ),
    },
    {
      key: 'registered',
      header: 'Registered',
      cell: (f) => (
        <div className="text-sm whitespace-nowrap">
          <p>{formatDate(f.registered_at)}</p>
          <p className="text-xs text-slate-500">{SOURCE_LABELS[f.source]}</p>
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Farmer list"
        description="Every registered grower and application. Records are never deleted."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Farmer list' }]}
        actions={
          <>
            {can.export && (
              <Popover
                label="Export farmers"
                panelClassName="w-56"
                trigger={(props) => (
                  <Button {...props} variant="outline" icon={<Download className="size-4" />} loading={exporting}>
                    Export
                  </Button>
                )}
              >
                {(close) => (
                  <div className="py-1">
                    <p className="px-3 pt-1 pb-2 text-xs text-slate-500">Exports the list with the current filters. Bank numbers are masked.</p>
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
            {can.import && (
              <Button variant="outline" icon={<FileUp className="size-4" />} onClick={() => navigate('/farmers/import')}>
                Import
              </Button>
            )}
            {can.create && (
              <Button icon={<Plus className="size-4" />} onClick={() => navigate('/farmers/new')}>
                Add farmer
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto]">
            <SearchInput label="Search farmers" placeholder="Name, Farmer ID, application no. or mobile" value={search} onChange={setSearch} />
            <Select aria-label="Filter by status" value={filters.status ?? ''} onChange={(e) => set({ status: e.target.value })}>
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Button
              variant={showFilters ? 'secondary' : 'outline'}
              icon={<SlidersHorizontal className="size-4" />}
              aria-expanded={showFilters}
              aria-controls="farmer-filters"
              onClick={() => setShowFilters((v) => !v)}
            >
              More filters
              {activeFilterCount(params) - (filters.status ? 1 : 0) > 0 && <Badge tone="brand">{activeFilterCount(params) - (filters.status ? 1 : 0)}</Badge>}
            </Button>
          </div>
          {showFilters && (
            <div id="farmer-filters" className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField id="f-district" label="District">
                <Select id="f-district" value={String(filters.district)} onChange={(e) => set({ district: e.target.value, taluka: '' })}>
                  <option value="">All districts</option>
                  {districts.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="f-taluka" label="Taluka">
                <Select id="f-taluka" value={String(filters.taluka)} disabled={!filters.district} onChange={(e) => set({ taluka: e.target.value })}>
                  <option value="">All talukas</option>
                  {talukas.data?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="f-source" label="Registered by">
                <Select id="f-source" value={filters.source} onChange={(e) => set({ source: e.target.value })}>
                  <option value="">Any</option>
                  <option value="SELF">Self-registered</option>
                  <option value="STAFF">Added by staff</option>
                  <option value="IMPORT">Imported</option>
                </Select>
              </FormField>
              <FormField id="f-bank" label="Bank details">
                <Select id="f-bank" value={filters.bank_verified} onChange={(e) => set({ bank_verified: e.target.value })}>
                  <option value="">Any</option>
                  <option value="true">Verified</option>
                  <option value="false">Not verified</option>
                </Select>
              </FormField>
              <FormField id="f-from" label="Registered from">
                <Input id="f-from" type="date" value={filters.registered_from ?? ''} onChange={(e) => set({ registered_from: e.target.value })} />
              </FormField>
              <FormField id="f-to" label="Registered to">
                <Input id="f-to" type="date" value={filters.registered_to ?? ''} onChange={(e) => set({ registered_to: e.target.value })} />
              </FormField>
              <div className="flex flex-col justify-end gap-2 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="size-4 accent-brand-700"
                    checked={filters.pending_documents === 'true'}
                    onChange={(e) => set({ pending_documents: e.target.checked ? 'true' : '' })}
                  />
                  Documents waiting for review
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="size-4 accent-brand-700"
                    checked={filters.needs_duplicate_review === 'true'}
                    onChange={(e) => set({ needs_duplicate_review: e.target.checked ? 'true' : '' })}
                  />
                  Possible duplicates to review
                </label>
              </div>
              {activeFilterCount(params) > 0 && (
                <div className="flex items-end sm:col-span-2 lg:col-span-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<X className="size-4" />}
                    onClick={() => {
                      setSearch('')
                      setParams(new URLSearchParams(), { replace: true })
                    }}
                  >
                    Clear all filters
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
        <DataTable
          caption="Farmers"
          columns={columns}
          rows={query.data?.items}
          rowKey={(f) => f.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(f) => navigate(`/farmers/${f.id}`)}
          empty={{
            icon: <Sprout className="size-6" />,
            title: filtered ? 'No farmers match your filters' : 'No farmers yet',
            description: filtered ? 'Try a different search or clear the filters.' : 'Farmers appear here when they register or are added by staff.',
            action:
              !filtered && can.create ? (
                <Button icon={<Plus className="size-4" />} onClick={() => navigate('/farmers/new')}>
                  Add farmer
                </Button>
              ) : undefined,
          }}
          mobileCard={(f) => (
            <Link to={`/farmers/${f.id}`} className="flex items-start gap-3">
              <Avatar name={f.full_name} size="sm" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate font-medium text-slate-900">{f.full_name}</p>
                  <span className="shrink-0 font-mono text-xs text-slate-500">{f.farmer_code ?? f.application_ref}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {f.village_name}, {f.taluka_name} · {maskMobile(f.mobile)}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <FarmerStatusBadge status={f.status} />
                  {f.has_possible_duplicates && <Badge tone="danger">Possible duplicate</Badge>}
                  {f.pending_documents > 0 && <Badge tone="warning">{f.pending_documents} to review</Badge>}
                </div>
              </div>
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
    </>
  )
}
