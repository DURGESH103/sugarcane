import { Sprout, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Badge, Button, Card, DataTable, Input, PageHeader, Pagination, SearchInput, Select, type Column } from '@/components/ui'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { formatDate, plural } from '@/lib/format'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useCrops, useVarieties } from '../api'
import { CropStatusBadge } from '../components/CropStatusBadge'
import { CROP_STATUS_LABELS, formatArea, formatHectares } from '../constants'
import type { Crop, CropStatus } from '../types'

const KEYS = ['search', 'season', 'status', 'variety', 'crop_type', 'harvest_from', 'harvest_to', 'land', 'farmer'] as const

/** Crop registrations across seasons: the crop history of the whole catchment. */
export function CropListPage() {
  const navigate = useNavigate()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const varieties = useVarieties(true)
  const query = useCrops({ ...f.query, page: f.page, page_size: 20 })
  const filtered = f.active > 0 || !!f.values.search

  const columns: Column<Crop>[] = [
    {
      key: 'number',
      header: 'Crop',
      cell: (c) => (
        <div>
          <p className="font-mono text-sm font-medium text-slate-900">{c.registration_number}</p>
          <p className="text-xs text-slate-500">
            {c.season.name} · {c.crop_type_label}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer and plot',
      cell: (c) => (
        <div>
          <p className="text-slate-800">{c.farmer.full_name}</p>
          <Link to={`/land/${c.land.id}`} className="text-xs text-brand-700 hover:underline" onClick={(e) => e.stopPropagation()}>
            Survey {c.land.survey_number}, {c.land.village_name}
          </Link>
        </div>
      ),
    },
    { key: 'variety', header: 'Variety', cell: (c) => c.variety.code },
    {
      key: 'area',
      header: 'Planted',
      cell: (c) => (
        <div className="text-sm whitespace-nowrap">
          <p>{formatArea(c.planted_area, c.land.area_unit.name)}</p>
          {c.land.area_unit.code !== 'HECTARE' && <p className="text-xs text-slate-500">{formatHectares(c.planted_area_hectares)}</p>}
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Planted / harvest',
      cell: (c) => (
        <div className="text-xs whitespace-nowrap text-slate-600">
          <p>Planted {formatDate(c.planting_date)}</p>
          <p>{c.harvest_completed_on ? `Harvested ${formatDate(c.harvest_completed_on)}` : `Expected ${formatDate(c.expected_harvest_date)}`}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (c) => (
        <div className="space-y-1">
          <CropStatusBadge status={c.status} />
          {c.delivery_count > 0 && <p className="text-xs text-slate-500">{plural(c.delivery_count, 'delivery', 'deliveries')}</p>}
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Crop registrations"
        description="Registered cane crops of every season. Filter by season to see the crop history."
        breadcrumbs={[{ label: 'Land', to: '/land' }, { label: 'Crops' }]}
      />
      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_160px_170px_150px]">
            <SearchInput label="Search crops" placeholder="Crop no., farmer, survey no., variety" value={f.search} onChange={f.setSearch} />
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
              <option value="REGISTERED,HARVESTING">Standing (not harvested)</option>
              {(Object.keys(CROP_STATUS_LABELS) as CropStatus[]).map((s) => (
                <option key={s} value={s}>
                  {CROP_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select aria-label="Variety" value={f.values.variety} onChange={(e) => f.set({ variety: e.target.value })}>
              <option value="">Any variety</option>
              {varieties.data?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.code}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-[150px_auto_auto_1fr] sm:items-end">
            <Select aria-label="Crop type" value={f.values.crop_type} onChange={(e) => f.set({ crop_type: e.target.value })}>
              <option value="">Plant and ratoon</option>
              <option value="PLANT">Plant crop</option>
              <option value="RATOON">Ratoon</option>
            </Select>
            <label className="text-xs text-slate-500">
              Expected harvest from
              <Input type="date" value={f.values.harvest_from} onChange={(e) => f.set({ harvest_from: e.target.value })} />
            </label>
            <label className="text-xs text-slate-500">
              to
              <Input type="date" value={f.values.harvest_to} onChange={(e) => f.set({ harvest_to: e.target.value })} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {(f.values.land || f.values.farmer) && <Badge tone="brand">Filtered to one {f.values.land ? 'plot' : 'farmer'}</Badge>}
              {(filtered || f.values.land || f.values.farmer) && (
                <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={f.clear}>
                  Clear filters
                </Button>
              )}
            </div>
          </div>
        </div>
        <DataTable
          caption="Crop registrations"
          columns={columns}
          rows={query.data?.items}
          rowKey={(c) => c.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(c) => navigate(`/land/${c.land.id}`)}
          empty={{
            icon: <Sprout className="size-6" />,
            title: filtered ? 'No crops match your filters' : 'No crops registered yet',
            description: 'Crops are registered from a land record.',
          }}
          mobileCard={(c) => (
            <Link to={`/land/${c.land.id}`} className="block space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-sm font-medium text-slate-900">{c.registration_number}</p>
                <CropStatusBadge status={c.status} />
              </div>
              <p className="text-sm text-slate-700">
                {c.farmer.full_name} · {c.variety.code}
              </p>
              <p className="text-xs text-slate-500">
                {c.season.name} · {formatArea(c.planted_area, c.land.area_unit.name)} · survey {c.land.survey_number}
              </p>
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
    </>
  )
}
