import { Map as MapIcon, Plus, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Badge, Button, Card, DataTable, PageHeader, Pagination, SearchInput, Select, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useSeasons } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useLandRecords, useVarieties } from '../api'
import { CropStatusBadge } from '../components/CropStatusBadge'
import { describeArea } from '../constants'
import type { LandRecord } from '../types'

const KEYS = ['search', 'state', 'season', 'variety', 'has_open_crop', 'farmer'] as const

export function LandListPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const f = useUrlFilters(KEYS)
  const seasons = useSeasons()
  const varieties = useVarieties(true)
  const query = useLandRecords({ ...f.query, page: f.page, page_size: 20 })
  const canManage = hasPermission(PERMISSIONS.LAND_MANAGE)
  const filtered = f.active > 0 || !!f.values.search

  const columns: Column<LandRecord>[] = [
    {
      key: 'plot',
      header: 'Plot',
      cell: (l) => (
        <div>
          <Link to={`/land/${l.id}`} className="font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
            Survey {l.survey_number}
          </Link>
          <p className="text-xs text-slate-500">
            {l.location.village_name}, {l.location.taluka_name}
            {l.khata_number ? ` · khata ${l.khata_number}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      cell: (l) => (
        <div>
          <p className="text-slate-800">{l.farmer.full_name}</p>
          <p className="font-mono text-xs text-slate-500">{l.farmer.farmer_code ?? l.farmer.application_ref}</p>
        </div>
      ),
    },
    { key: 'area', header: 'Area', cell: (l) => <span className="whitespace-nowrap">{describeArea(l.area, l.area_unit.name, l.area_hectares)}</span> },
    {
      key: 'crop',
      header: 'Current crop',
      cell: (l) =>
        l.open_crops.length ? (
          <div className="space-y-1">
            {l.open_crops.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium text-slate-800">{c.variety.code}</span>
                <span className="text-slate-500">{c.season.name}</span>
                <CropStatusBadge status={c.status} />
              </div>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-500">None</span>
        ),
    },
    {
      key: 'state',
      header: 'Record',
      cell: (l) => (l.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Archived</Badge>),
    },
  ]

  return (
    <>
      <PageHeader
        title="Land records"
        description="Plots held by farmers and the cane on them."
        breadcrumbs={[{ label: 'Land', to: '/land' }, { label: 'Land records' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => navigate(f.values.farmer ? `/land/new?farmer=${f.values.farmer}` : '/land/new')}>
              Add land
            </Button>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_160px_160px_160px_160px]">
          <SearchInput label="Search land" placeholder="Survey no., khata, farmer, village" value={f.search} onChange={f.setSearch} />
          <Select aria-label="Record state" value={f.values.state} onChange={(e) => f.set({ state: e.target.value })}>
            <option value="">Active records</option>
            <option value="archived">Archived</option>
            <option value="all">All records</option>
          </Select>
          <Select aria-label="Season" value={f.values.season} onChange={(e) => f.set({ season: e.target.value })}>
            <option value="">Any season</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                Crop in {s.name}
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
          <Select aria-label="Crop" value={f.values.has_open_crop} onChange={(e) => f.set({ has_open_crop: e.target.value })}>
            <option value="">With or without crop</option>
            <option value="true">Has a standing crop</option>
            <option value="false">No standing crop</option>
          </Select>
          {(filtered || f.values.farmer) && (
            <div className="sm:col-span-2 lg:col-span-5">
              <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={f.clear}>
                Clear filters{f.values.farmer ? ' (including the farmer)' : ''}
              </Button>
            </div>
          )}
        </div>
        <DataTable
          caption="Land records"
          columns={columns}
          rows={query.data?.items}
          rowKey={(l) => l.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          onRowClick={(l) => navigate(`/land/${l.id}`)}
          empty={{
            icon: <MapIcon className="size-6" />,
            title: filtered ? 'No land matches your filters' : 'No land recorded yet',
            description: filtered ? 'Try a different search or clear the filters.' : 'Land is added from a farmer’s page or with Add land.',
            action:
              !filtered && canManage ? (
                <Button icon={<Plus className="size-4" />} onClick={() => navigate('/land/new')}>
                  Add land
                </Button>
              ) : undefined,
          }}
          mobileCard={(l) => (
            <Link to={`/land/${l.id}`} className="block space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-slate-900">Survey {l.survey_number}</p>
                {!l.is_active && <Badge tone="neutral">Archived</Badge>}
              </div>
              <p className="text-sm text-slate-700">{l.farmer.full_name}</p>
              <p className="text-xs text-slate-500">
                {l.location.village_name} · {describeArea(l.area, l.area_unit.name, l.area_hectares)}
              </p>
              {l.open_crops.map((c) => (
                <div key={c.id} className="flex items-center gap-1.5 text-xs">
                  <span className="font-medium">{c.variety.code}</span>
                  <CropStatusBadge status={c.status} />
                </div>
              ))}
            </Link>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
    </>
  )
}
