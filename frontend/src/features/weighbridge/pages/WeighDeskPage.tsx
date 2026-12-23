import { useState } from 'react'
import { ArrowLeft, CheckCircle2, Keyboard, Scale, Truck, XCircle } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  FormField,
  Input,
  PageHeader,
  ReasonDialog,
  SearchInput,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { useDeliveries } from '@/features/procurement/api'
import { displayRegistration } from '@/features/procurement/constants'
import type { DeliveryListItem } from '@/features/procurement/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { useCaptureGross, useDevices, useLiveReading, useWeighmentAction, useWeighments } from '../api'
import { DESK_DEVICE_KEY, capturable, formatKg, kgToQuintals, manualWeightProblem } from '../constants'
import { LiveWeight } from '../components/LiveWeight'
import { SourceBadge } from '../components/StatusBadges'
import type { CaptureInput, Device, WeighmentDetail, WeighmentListItem } from '../types'

type Selection = { kind: 'gross'; delivery: DeliveryListItem } | { kind: 'second'; weighment: WeighmentListItem | WeighmentDetail }

/**
 * The weighbridge operator's screen: live weight, the vehicles waiting for each weighing, and one
 * clear action at a time. Built for touchscreens and tablets in the weighbridge cabin.
 */
export function WeighDeskPage() {
  const { hasPermission } = useAuth()
  const [params, setParams] = useSearchParams()
  const canManual = hasPermission(PERMISSIONS.WEIGHBRIDGE_MANUAL)
  const mode = params.get('mode') === 'manual' && canManual ? 'manual' : 'auto'
  const devices = useDevices()
  const active = devices.data?.filter((d) => d.is_active) ?? []
  const [deviceId, setDeviceId] = useState<number | null>(() => Number(localStorage.getItem(DESK_DEVICE_KEY)) || null)
  const device = active.find((d) => d.id === deviceId) ?? active[0] ?? null
  const live = useLiveReading(mode === 'auto' ? (device?.id ?? null) : null)
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim())
  const [selection, setSelection] = useState<Selection | null>(null)

  const chooseDevice = (id: number) => {
    setDeviceId(id)
    localStorage.setItem(DESK_DEVICE_KEY, String(id))
  }

  if (devices.isLoading) return <Skeleton className="h-64 w-full" />
  if (!active.length) {
    return (
      <>
        <PageHeader title="Weighment desk" />
        <Alert tone="warning" title="No weighbridge is set up">
          A manager must add the weighbridge under Weighbridge → Devices before vehicles can be weighed.
          {hasPermission(PERMISSIONS.WEIGHBRIDGE_DEVICES) && (
            <>
              {' '}
              <Link to="/weighbridge/devices" className="font-medium underline">
                Add a weighbridge
              </Link>
            </>
          )}
        </Alert>
      </>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">Weighment desk</h1>
          <p className="text-sm text-slate-500">Gross when the loaded vehicle comes in, tare when it leaves empty.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active.length > 1 && (
            <Select aria-label="Weighbridge" className="h-12 w-72 text-base" value={device?.id ?? ''} onChange={(e) => chooseDevice(Number(e.target.value))}>
              {active.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </Select>
          )}
          <div role="tablist" aria-label="Weighing mode" className="flex rounded-xl bg-slate-100 p-1">
            <ModeTab selected={mode === 'auto'} onClick={() => setParams({}, { replace: true })} icon={<Scale className="size-5" />} label="Weighbridge" />
            {canManual && (
              <ModeTab
                selected={mode === 'manual'}
                onClick={() => setParams({ mode: 'manual' }, { replace: true })}
                icon={<Keyboard className="size-5" />}
                label="Manual entry"
              />
            )}
          </div>
        </div>
      </div>

      {mode === 'auto' ? (
        <LiveWeight live={live.data} deviceCode={device!.code} loading={live.isLoading} />
      ) : (
        <Alert tone="warning" title="Manual entry">
          Use this only when the weighbridge cannot be read. Each manual weight needs a reason and is marked “Manual entry” on the slip and in reports.
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <SearchInput label="Find a vehicle or delivery" placeholder="Vehicle number or delivery ID" value={search} onChange={setSearch} inputSize="lg" />
          <WaitingLists term={term} selection={selection} onSelect={setSelection} />
        </div>
        <div className="lg:col-span-3">
          {selection ? (
            <ActionPanel
              key={selection.kind === 'gross' ? `g${selection.delivery.id}` : `s${selection.weighment.id}`}
              selection={selection}
              device={device!}
              mode={mode}
              live={live.data}
              onDone={setSelection}
            />
          ) : (
            <Card>
              <CardBody className="py-12 text-center text-slate-500">
                <Truck className="mx-auto size-10 text-slate-300" aria-hidden="true" />
                <p className="mt-3 text-base">Choose the vehicle on the weighbridge from the lists.</p>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function ModeTab({ selected, onClick, icon, label }: { selected: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={cn('flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold', selected ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600')}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </button>
  )
}

function WaitingLists({ term, selection, onSelect }: { term: string; selection: Selection | null; onSelect: (s: Selection) => void }) {
  const gross = useDeliveries({ status: 'ARRIVED', weighment_status: 'PENDING', search: term || undefined, ordering: 'arrived_at', page_size: 20 })
  const second = useWeighments({ status: 'IN_PROGRESS', search: term || undefined, ordering: 'gross_at', page_size: 20 }, { poll: true })
  const selectedId = selection?.kind === 'gross' ? `g${selection.delivery.id}` : selection ? `s${selection.weighment.id}` : ''

  return (
    <>
      <Card>
        <CardHeader
          title="Waiting for gross (loaded)"
          description="Arrived at the gate, not weighed yet."
          actions={<Badge tone="neutral">{gross.data?.pagination.total ?? '…'}</Badge>}
        />
        <ul className="divide-y divide-slate-100" aria-label="Vehicles waiting for gross weight">
          {gross.data?.items.map((d) => (
            <li key={d.id}>
              <QueueButton
                selected={selectedId === `g${d.id}`}
                onClick={() => onSelect({ kind: 'gross', delivery: d })}
                title={d.vehicle ? displayRegistration(d.vehicle.registration_number) : d.delivery_number}
                lines={[`${d.farmer.full_name} · ${d.variety.code}`, `${d.delivery_number} · arrived ${formatRelative(d.arrived_at)}`]}
              />
            </li>
          ))}
          {gross.data && gross.data.items.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">No vehicles waiting.</li>}
        </ul>
      </Card>
      <Card>
        <CardHeader
          title="Waiting for tare (empty)"
          description="Gross taken; weigh again after unloading."
          actions={<Badge tone="neutral">{second.data?.pagination.total ?? '…'}</Badge>}
        />
        <ul className="divide-y divide-slate-100" aria-label="Vehicles waiting for tare weight">
          {second.data?.items.map((w) => (
            <li key={w.id}>
              <QueueButton
                selected={selectedId === `s${w.id}`}
                onClick={() => onSelect({ kind: 'second', weighment: w })}
                title={displayRegistration(w.vehicle_number)}
                lines={[
                  `${w.farmer.full_name} · gross ${formatKg(w.gross_kg)}`,
                  w.tare_kg ? 'Tare taken — confirm' : `${w.slip_number} · ${formatRelative(w.gross_at)}`,
                ]}
                badge={w.tare_kg ? <Badge tone="info">Check and confirm</Badge> : undefined}
              />
            </li>
          ))}
          {second.data && second.data.items.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">No vehicles waiting.</li>}
        </ul>
      </Card>
    </>
  )
}

function QueueButton({
  selected,
  onClick,
  title,
  lines,
  badge,
}: {
  selected: boolean
  onClick: () => void
  title: string
  lines: string[]
  badge?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn('flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors', selected ? 'bg-brand-50' : 'hover:bg-slate-50')}
    >
      <span className="min-w-0">
        <span className="block font-mono text-lg font-semibold text-slate-900">{title}</span>
        {lines.map((line) => (
          <span key={line} className="block truncate text-sm text-slate-500">
            {line}
          </span>
        ))}
      </span>
      {badge}
    </button>
  )
}

// --------------------------------------------------------------------------- the action for the chosen vehicle
function ActionPanel({
  selection,
  device,
  mode,
  live,
  onDone,
}: {
  selection: Selection
  device: Device
  mode: 'auto' | 'manual'
  live: ReturnType<typeof useLiveReading>['data']
  onDone: (s: Selection | null) => void
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const startGross = useCaptureGross()
  const weighmentId = selection.kind === 'second' ? selection.weighment.id : 0
  const action = useWeighmentAction(weighmentId)
  const [manualKg, setManualKg] = useState('')
  const [notes, setNotes] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [voiding, setVoiding] = useState(false)

  const weighment = selection.kind === 'second' ? selection.weighment : null
  const step = selection.kind === 'gross' ? 'gross' : weighment?.tare_kg ? 'review' : 'tare'
  const delivery = selection.kind === 'gross' ? selection.delivery : null
  const vehicle = delivery?.vehicle ? displayRegistration(delivery.vehicle.registration_number) : weighment ? displayRegistration(weighment.vehicle_number) : ''
  const farmerName = delivery?.farmer.full_name ?? weighment?.farmer.full_name
  const busy = startGross.isPending || action.isPending

  const capture = async () => {
    setProblem(null)
    let input: CaptureInput
    if (mode === 'manual') {
      const issue = manualWeightProblem(manualKg, device, step === 'tare' ? weighment?.effective_gross_kg : null)
      if (issue) return setProblem(issue)
      if (notes.trim().length < 5) return setProblem('Say why the weight is entered by hand.')
      input = { source: 'MANUAL', device: device.id, weight_kg: manualKg.trim(), notes: notes.trim() }
    } else {
      if (!capturable(live)) return setProblem('Wait until the weight is stable.')
      input = { source: 'DEVICE', device: device.id, reading: live!.reading!.reading_id }
    }
    try {
      if (step === 'gross') {
        const saved = await startGross.mutateAsync({ ...input, delivery: delivery!.id })
        toast.success('Gross weight captured', `${vehicle}: ${formatKg(saved.gross_kg)}. Send the vehicle to unload.`)
        onDone(null)
      } else {
        const saved = await action.mutateAsync({ action: 'tare', body: input })
        onDone({ kind: 'second', weighment: saved })
      }
      setManualKg('')
      setNotes('')
    } catch (error) {
      setProblem(ApiError.from(error).message)
    }
  }

  const confirm = async () => {
    setProblem(null)
    try {
      const saved = await action.mutateAsync({ action: 'confirm', body: {} })
      toast.success('Weighment confirmed', `${saved.slip_number}: net ${formatKg(saved.net_kg)}`)
      navigate(`/weighbridge/records/${saved.id}?confirmed=1`)
    } catch (error) {
      setProblem(ApiError.from(error).message)
    }
  }

  const liveWeight = live?.reading ? formatKg(live.reading.weight_kg) : '—'

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg">{vehicle}</span>
            <Badge tone="brand">{step === 'gross' ? 'Step 1 · Gross' : step === 'tare' ? 'Step 2 · Tare' : 'Step 3 · Check and confirm'}</Badge>
          </span>
        }
        description={`${farmerName} · ${delivery?.delivery_number ?? weighment?.delivery.delivery_number}`}
        actions={
          <Button variant="ghost" size="sm" icon={<ArrowLeft className="size-4" />} onClick={() => onDone(null)}>
            Back
          </Button>
        }
      />
      <CardBody className="space-y-5">
        {problem && <Alert tone="danger">{problem}</Alert>}

        {weighment && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Figure label="Gross (loaded)" value={formatKg(weighment.effective_gross_kg)} sub={<SourceBadge source={weighment.gross_source} />} />
            <Figure
              label="Tare (empty)"
              value={formatKg(weighment.effective_tare_kg)}
              sub={weighment.tare_source ? <SourceBadge source={weighment.tare_source} /> : 'Not yet'}
            />
            <Figure
              label="Net cane"
              value={weighment.net_kg ? formatKg(weighment.net_kg) : '—'}
              sub={weighment.net_kg ? kgToQuintals(weighment.net_kg) : ''}
              strong
              className="col-span-2 sm:col-span-1"
            />
          </dl>
        )}

        {step !== 'review' &&
          (mode === 'auto' ? (
            <Button
              size="lg"
              className="h-16 w-full text-lg"
              icon={<Scale className="size-6" />}
              disabled={!capturable(live) || busy}
              loading={busy}
              onClick={capture}
            >
              Capture {step === 'gross' ? 'gross' : 'tare'} {capturable(live) ? liveWeight : ''}
            </Button>
          ) : (
            <div className="space-y-4">
              <FormField id="manual-kg" label={`${step === 'gross' ? 'Gross' : 'Tare'} weight (kg)`} required>
                <Input
                  id="manual-kg"
                  inputMode="decimal"
                  className="h-16 font-mono text-3xl"
                  value={manualKg}
                  onChange={(e) => setManualKg(e.target.value)}
                  autoComplete="off"
                />
              </FormField>
              <FormField id="manual-notes" label="Reason for manual entry" required hint="For example: indicator display failed, printed ticket WB-0042.">
                <Textarea id="manual-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </FormField>
              <Button size="lg" className="h-14 w-full text-lg" icon={<Keyboard className="size-5" />} loading={busy} onClick={capture}>
                Save {step === 'gross' ? 'gross' : 'tare'} weight
              </Button>
            </div>
          ))}

        {step === 'review' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Check the weights with the driver. Confirming accepts the delivery with the net weight and frees the vehicle.
            </p>
            <Button size="lg" className="h-16 w-full text-lg" icon={<CheckCircle2 className="size-6" />} loading={busy} onClick={confirm}>
              Confirm weighment
            </Button>
          </div>
        )}

        {weighment && (
          <Button variant="ghost" className="text-red-700 hover:bg-red-50" icon={<XCircle className="size-4" />} onClick={() => setVoiding(true)}>
            Void this weighment
          </Button>
        )}
      </CardBody>
      {weighment && (
        <ReasonDialog
          open={voiding}
          onClose={() => setVoiding(false)}
          title="Void weighment"
          description="The weights taken so far are kept in the record but not used. The delivery can then be weighed again."
          requireText
          tone="danger"
          confirmLabel="Void weighment"
          onConfirm={async (reason) => {
            await action.mutateAsync({ action: 'void', body: { reason } })
            toast.success('Weighment voided')
            onDone(null)
          }}
        />
      )}
    </Card>
  )
}

function Figure({ label, value, sub, strong, className }: { label: string; value: string; sub?: React.ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn('rounded-lg border px-4 py-3', strong ? 'border-brand-300 bg-brand-50' : 'border-slate-200', className)}>
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className={cn('mt-1 font-mono font-bold text-slate-900 tabular-nums', strong ? 'text-3xl' : 'text-2xl')}>{value}</dd>
      {sub && <dd className="mt-1 text-xs text-slate-500">{sub}</dd>}
    </div>
  )
}
