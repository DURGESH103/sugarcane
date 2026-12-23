import { useState } from 'react'
import { Copy, KeyRound, Pencil, Plus } from 'lucide-react'
import { useParams } from 'react-router'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Drawer,
  ErrorState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { useCalibrations, useDevice, useDeviceLogs, useIssueKey, useLiveReading, useRecordCalibration } from '../api'
import { formatKg } from '../constants'
import { DeviceForm } from '../components/DeviceForm'
import { LiveWeight } from '../components/LiveWeight'
import { CalibrationBadge, ConnectionBadge } from '../components/StatusBadges'
import type { Device } from '../types'

export function DeviceDetailPage() {
  const id = Number(useParams().id)
  const device = useDevice(id)
  if (device.isLoading) return <Skeleton className="h-64 w-full" />
  if (device.isError || !device.data) return <ErrorState message={ApiError.from(device.error).message} onRetry={() => device.refetch()} />
  return <DeviceView device={device.data} />
}

function DeviceView({ device }: { device: Device }) {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.WEIGHBRIDGE_DEVICES)
  const live = useLiveReading(device.id)
  const logs = useDeviceLogs(device.id)
  const calibrations = useCalibrations(device.id)
  const [editing, setEditing] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [calibrating, setCalibrating] = useState(false)

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${device.code} · ${device.name}`}
        description={`${device.connection_type_label}${device.location ? ` · ${device.location}` : ''}`}
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Devices', to: '/weighbridge/devices' }, { label: device.code }]}
        actions={
          canManage && (
            <>
              <Button variant="outline" icon={<KeyRound className="size-4" />} onClick={() => setKeyOpen(true)}>
                {device.has_key ? 'Replace agent key' : 'Issue agent key'}
              </Button>
              <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
                Edit
              </Button>
            </>
          )
        }
      />
      {!device.is_active && <Alert tone="warning">This weighbridge is not in use. The agent will not read it and it cannot be chosen for weighments.</Alert>}

      <LiveWeight live={live.data} deviceCode={device.code} loading={live.isLoading} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Agent" />
          <CardBody className="space-y-2 text-sm">
            <ConnectionBadge state={device.connection} />
            <p className="text-slate-600">{device.agent_message || '—'}</p>
            <p className="text-xs text-slate-500">
              Last heard {formatDateTime(device.last_seen_at)}
              {device.agent_version ? ` · version ${device.agent_version}` : ''}
            </p>
            <p className="text-xs text-slate-500">
              Key {device.has_key ? `${device.api_key_prefix}… issued ${formatDateTime(device.api_key_issued_at)}` : 'not issued'}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Limits and checks" />
          <CardBody>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-slate-500">Capacity</dt>
              <dd>{formatKg(device.capacity_kg)}</dd>
              <dt className="text-slate-500">Minimum</dt>
              <dd>{formatKg(device.min_weight_kg)}</dd>
              <dt className="text-slate-500">Division</dt>
              <dd>{formatKg(device.resolution_kg)}</dd>
              <dt className="text-slate-500">Stable after</dt>
              <dd>
                {device.stability_count} readings within {formatKg(device.stability_tolerance_kg)}
              </dd>
              <dt className="text-slate-500">Reading valid for</dt>
              <dd>{device.max_reading_age_seconds} s</dd>
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Calibration"
            actions={
              canManage && (
                <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setCalibrating(true)}>
                  Record
                </Button>
              )
            }
          />
          <CardBody className="space-y-2 text-sm">
            <CalibrationBadge state={device.calibration.state} />
            <ul className="space-y-1.5">
              {calibrations.data?.map((c) => (
                <li key={c.id} className="text-xs text-slate-600">
                  <span className="font-medium text-slate-800">{c.certificate_number}</span> · {formatDate(c.calibrated_on)} to {formatDate(c.valid_until)}
                  {c.agency ? ` · ${c.agency}` : ''} · recorded by {c.recorded_by_name}
                </li>
              ))}
              {calibrations.data?.length === 0 && <li className="text-xs text-slate-500">No calibration recorded.</li>}
            </ul>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Device log" description="Connections, errors, rejected readings and configuration changes. Newest first." />
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {logs.data?.map((l) => (
            <li key={l.id} className="flex flex-col gap-0.5 px-5 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-4">
              <span className="w-40 shrink-0 text-xs text-slate-500">{formatDateTime(l.created_at)}</span>
              <span className="w-44 shrink-0 font-medium text-slate-800">{l.event_label}</span>
              <span className="text-slate-600">{l.message}</span>
            </li>
          ))}
          {logs.data?.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">Nothing logged yet.</li>}
        </ul>
      </Card>

      <Drawer open={editing} onClose={() => setEditing(false)} title="Edit weighbridge" width="sm:max-w-2xl">
        {editing && <DeviceForm device={device} onDone={() => setEditing(false)} />}
      </Drawer>
      <IssueKeyDialog open={keyOpen} onClose={() => setKeyOpen(false)} device={device} />
      <CalibrationDialog open={calibrating} onClose={() => setCalibrating(false)} deviceId={device.id} />
    </div>
  )
}

function IssueKeyDialog({ open, onClose, device }: { open: boolean; onClose: () => void; device: Device }) {
  const toast = useToast()
  const issue = useIssueKey(device.id)
  const [key, setKey] = useState<string | null>(null)
  const close = () => {
    setKey(null)
    onClose()
  }
  if (!key) {
    return (
      <ConfirmDialog
        open={open}
        title={device.has_key ? 'Replace the agent key?' : 'Issue an agent key?'}
        message={
          device.has_key
            ? 'The agent on the weighbridge PC stops working until it is given the new key.'
            : 'The key lets the agent on the weighbridge PC send readings for this weighbridge.'
        }
        tone={device.has_key ? 'danger' : 'primary'}
        confirmLabel={device.has_key ? 'Replace key' : 'Issue key'}
        loading={issue.isPending}
        onCancel={close}
        onConfirm={async () => {
          try {
            setKey((await issue.mutateAsync()).key)
          } catch (error) {
            toast.error('Could not issue the key', ApiError.from(error).message)
          }
        }}
      />
    )
  }
  return (
    <Modal open={open} onClose={close} title="Agent key" description="Shown only once. Copy it to the weighbridge PC now.">
      <div className="space-y-4">
        <p className="rounded-lg bg-slate-100 px-3 py-2 font-mono text-sm break-all" data-testid="agent-key">
          {key}
        </p>
        <p className="text-sm text-slate-600">
          On the weighbridge PC set the environment variable <code className="font-mono">WEIGHBRIDGE_AGENT_KEY</code> to this value and restart the agent. The
          server keeps only a fingerprint of the key.
        </p>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            icon={<Copy className="size-4" />}
            onClick={() => {
              void navigator.clipboard?.writeText(key)
              toast.success('Key copied')
            }}
          >
            Copy
          </Button>
          <Button onClick={close}>Done</Button>
        </div>
      </div>
    </Modal>
  )
}

function CalibrationDialog({ open, onClose, deviceId }: { open: boolean; onClose: () => void; deviceId: number }) {
  return (
    <Modal open={open} onClose={onClose} title="Record calibration" description="From the stamping or calibration certificate.">
      {open && <CalibrationForm deviceId={deviceId} onClose={onClose} />}
    </Modal>
  )
}

function CalibrationForm({ deviceId, onClose }: { deviceId: number; onClose: () => void }) {
  const toast = useToast()
  const record = useRecordCalibration(deviceId)
  const [v, setV] = useState({ calibrated_on: '', valid_until: '', certificate_number: '', agency: '', remarks: '' })
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!v.calibrated_on || !v.valid_until || !v.certificate_number.trim()) return setError('Enter the dates and the certificate number.')
    if (v.valid_until < v.calibrated_on) return setError('The validity must end after the calibration date.')
    setError(null)
    try {
      await record.mutateAsync(v)
      toast.success('Calibration recorded')
      onClose()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value })
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="cal-on" label="Calibrated on" required>
          <Input id="cal-on" type="date" value={v.calibrated_on} onChange={set('calibrated_on')} />
        </FormField>
        <FormField id="cal-until" label="Valid until" required>
          <Input id="cal-until" type="date" value={v.valid_until} onChange={set('valid_until')} />
        </FormField>
      </div>
      <FormField id="cal-cert" label="Certificate number" required>
        <Input id="cal-cert" value={v.certificate_number} onChange={set('certificate_number')} />
      </FormField>
      <FormField id="cal-agency" label="Calibrated by">
        <Input id="cal-agency" value={v.agency} onChange={set('agency')} />
      </FormField>
      <FormField id="cal-remarks" label="Remarks">
        <Textarea id="cal-remarks" rows={2} value={v.remarks} onChange={set('remarks')} />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={record.isPending}>
          Record
        </Button>
      </div>
    </form>
  )
}
