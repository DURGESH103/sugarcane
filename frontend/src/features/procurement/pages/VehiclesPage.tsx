import { useState } from 'react'
import { Pencil, Plus, Truck } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Button, Card, DataTable, PageHeader, Pagination, SearchInput, Select, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useVehicles } from '../api'
import { VEHICLE_TYPE_LABELS, displayRegistration } from '../constants'
import { VehicleFormDialog } from '../components/VehicleFormDialog'
import type { Vehicle, VehicleType } from '../types'

const KEYS = ['search', 'state', 'vehicle_type', 'busy', 'transporter'] as const

export function VehiclesPage() {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.VEHICLES_MANAGE)
  const f = useUrlFilters(KEYS)
  const query = useVehicles({ ...f.query, page: f.page, page_size: 20 })
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null)

  const columns: Column<Vehicle>[] = [
    {
      key: 'number',
      header: 'Vehicle',
      cell: (v) => (
        <div>
          <p className="font-mono font-medium text-slate-900">{displayRegistration(v.registration_number)}</p>
          <p className="text-xs text-slate-500">{v.vehicle_type_label}</p>
        </div>
      ),
    },
    { key: 'transporter', header: 'Transporter / owner', cell: (v) => v.transporter?.name ?? (v.owner_name || '—') },
    {
      key: 'delivery',
      header: 'Current delivery',
      cell: (v) =>
        v.open_delivery_number ? (
          <Link to={`/deliveries/list?search=${v.open_delivery_number}`} className="font-mono text-sm text-brand-700 hover:underline">
            {v.open_delivery_number}
          </Link>
        ) : (
          <span className="text-xs text-slate-500">Free</span>
        ),
    },
    { key: 'state', header: 'In use', cell: (v) => (v.is_active ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">No</Badge>) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (v) => (
        <div className="flex justify-end gap-2">
          <Link to={`/deliveries/list?vehicle=${v.id}`} className="inline-flex h-9 items-center px-2 text-sm text-slate-600 hover:text-brand-700">
            Deliveries
          </Link>
          {canManage && (
            <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(v)}>
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Vehicles"
        description="Trucks, tractors and carts that bring cane. A vehicle carries one open delivery at a time."
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'Vehicles' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Register vehicle
            </Button>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_180px_160px_160px]">
          <SearchInput label="Search vehicles" placeholder="Number, owner or transporter" value={f.search} onChange={f.setSearch} />
          <Select aria-label="Type" value={f.values.vehicle_type} onChange={(e) => f.set({ vehicle_type: e.target.value })}>
            <option value="">All types</option>
            {(Object.keys(VEHICLE_TYPE_LABELS) as VehicleType[]).map((t) => (
              <option key={t} value={t}>
                {VEHICLE_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
          <Select aria-label="Delivery" value={f.values.busy} onChange={(e) => f.set({ busy: e.target.value })}>
            <option value="">Free or busy</option>
            <option value="true">On a delivery</option>
            <option value="false">Free</option>
          </Select>
          <Select aria-label="In use" value={f.values.state} onChange={(e) => f.set({ state: e.target.value })}>
            <option value="">In use</option>
            <option value="inactive">Not in use</option>
            <option value="all">All</option>
          </Select>
        </div>
        <DataTable
          caption="Vehicles"
          columns={columns}
          rows={query.data?.items}
          rowKey={(v) => v.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          empty={{ icon: <Truck className="size-6" />, title: 'No vehicles', description: 'Vehicles can also be registered while entering a delivery.' }}
          mobileCard={(v) => (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono font-medium text-slate-900">{displayRegistration(v.registration_number)}</p>
                <p className="text-xs text-slate-500">
                  {v.vehicle_type_label}
                  {v.transporter ? ` · ${v.transporter.name}` : ''}
                </p>
                {v.open_delivery_number && <Badge tone="warning">On {v.open_delivery_number}</Badge>}
              </div>
              {canManage && (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(v)}>
                  Edit
                </Button>
              )}
            </div>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
      <VehicleFormDialog open={editing !== null} onClose={() => setEditing(null)} vehicle={editing === 'new' ? null : editing} />
    </>
  )
}
