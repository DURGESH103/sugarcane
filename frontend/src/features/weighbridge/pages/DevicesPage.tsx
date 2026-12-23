import { useState } from 'react'
import { Pencil, Plus, Scale } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Button, Card, DataTable, Drawer, PageHeader, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import { useDevices } from '../api'
import { formatKg } from '../constants'
import { DeviceForm } from '../components/DeviceForm'
import { CalibrationBadge, ConnectionBadge } from '../components/StatusBadges'
import type { Device } from '../types'

export function DevicesPage() {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.WEIGHBRIDGE_DEVICES)
  const devices = useDevices({ poll: true })
  const [editing, setEditing] = useState<Device | 'new' | null>(null)

  const columns: Column<Device>[] = [
    {
      key: 'device',
      header: 'Weighbridge',
      cell: (d) => (
        <div>
          <Link to={`/weighbridge/devices/${d.id}`} className="font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
            {d.code} · {d.name}
          </Link>
          <p className="text-xs text-slate-500">
            {d.connection_type_label}
            {d.location ? ` · ${d.location}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Connection',
      cell: (d) => (
        <div className="space-y-1">
          <ConnectionBadge state={d.connection} />
          {d.last_seen_at && <p className="text-xs text-slate-500">Last heard {formatRelative(d.last_seen_at)}</p>}
        </div>
      ),
    },
    { key: 'calibration', header: 'Calibration', cell: (d) => <CalibrationBadge state={d.calibration.state} /> },
    { key: 'capacity', header: 'Capacity', cell: (d) => formatKg(d.capacity_kg) },
    { key: 'active', header: 'In use', cell: (d) => (d.is_active ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">No</Badge>) },
    ...(canManage
      ? [
          {
            key: 'edit',
            header: <span className="sr-only">Edit</span>,
            className: 'text-right',
            cell: (d: Device) => (
              <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(d)}>
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Weighbridges"
        description="Devices, the local agent that reads them, and their calibration. Status refreshes every few seconds."
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Devices' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Add weighbridge
            </Button>
          )
        }
      />
      <Card>
        <DataTable
          caption="Weighbridges"
          columns={columns}
          rows={devices.data}
          rowKey={(d) => d.id}
          loading={devices.isLoading}
          error={devices.isError ? ApiError.from(devices.error).message : null}
          onRetry={() => devices.refetch()}
          empty={{
            icon: <Scale className="size-6" />,
            title: 'No weighbridges yet',
            description: 'Add each weighbridge with its connection details from the indicator manual.',
          }}
          mobileCard={(d) => (
            <Link to={`/weighbridge/devices/${d.id}`} className="block space-y-1">
              <p className="font-medium text-slate-900">
                {d.code} · {d.name}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <ConnectionBadge state={d.connection} />
                <CalibrationBadge state={d.calibration.state} />
              </div>
            </Link>
          )}
        />
      </Card>
      <Drawer open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add weighbridge' : 'Edit weighbridge'} width="sm:max-w-2xl">
        {editing !== null && <DeviceForm device={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Drawer>
    </>
  )
}
