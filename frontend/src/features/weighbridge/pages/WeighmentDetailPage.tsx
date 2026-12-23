import { useState } from 'react'
import { Pencil, Printer } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { displayRegistration } from '@/features/procurement/constants'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { printSlip, useRequestCorrection, useWeighment } from '../api'
import { CORRECTION_TONES, formatKg, kgToQuintals } from '../constants'
import { SourceBadge, WeighmentStatusBadge } from '../components/StatusBadges'
import type { ReadingRecord, WeighmentDetail } from '../types'

export function WeighmentDetailPage() {
  const id = Number(useParams().id)
  const weighment = useWeighment(id)
  if (weighment.isLoading) return <Skeleton className="h-64 w-full" />
  if (weighment.isError || !weighment.data) return <ErrorState message={ApiError.from(weighment.error).message} onRetry={() => weighment.refetch()} />
  return <WeighmentView w={weighment.data} />
}

function WeighmentView({ w }: { w: WeighmentDetail }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [correcting, setCorrecting] = useState(false)
  const [printing, setPrinting] = useState(false)
  const pending = w.corrections.filter((c) => c.status === 'PENDING')

  const print = async () => {
    setPrinting(true)
    try {
      const slip = await printSlip(w.id)
      navigate(`/weighbridge/records/${w.id}/slip`, { state: { slip } })
    } catch (error) {
      toast.error('Could not prepare the slip', ApiError.from(error).message)
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={w.slip_number}
        description={`${displayRegistration(w.vehicle_number)} · ${w.farmer.full_name} · ${w.season.name}`}
        breadcrumbs={[{ label: 'Weighbridge', to: '/weighbridge' }, { label: 'Weighments', to: '/weighbridge/records' }, { label: w.slip_number }]}
        actions={
          w.status === 'COMPLETED' && (
            <>
              {hasPermission(PERMISSIONS.WEIGHBRIDGE_CORRECT_REQUEST) && (
                <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => setCorrecting(true)}>
                  Request correction
                </Button>
              )}
              <Button icon={<Printer className="size-4" />} loading={printing} onClick={print}>
                {w.slip_print_count ? 'Reprint slip' : 'Print slip'}
              </Button>
            </>
          )
        }
      />

      {params.get('confirmed') === '1' && (
        <Alert tone="success" title="Weighment confirmed">
          <span className="flex flex-wrap gap-x-3">
            Delivery {w.delivery.delivery_number} is accepted with {formatKg(w.net_kg)} ({kgToQuintals(w.net_kg)}).
            <button type="button" className="font-medium underline" onClick={() => setParams({}, { replace: true })}>
              Dismiss
            </button>
            <Link to="/weighbridge/desk" className="font-medium underline">
              Back to the desk
            </Link>
          </span>
        </Alert>
      )}
      {w.status === 'VOIDED' && (
        <Alert tone="warning" title="Voided">
          {w.void_reason} — {w.voided_by_name}, {formatDateTime(w.voided_at)}
        </Alert>
      )}
      {pending.length > 0 && (
        <Alert tone="info" title="Correction waiting for approval">
          {pending.map((c) => `${c.field_label}: ${formatKg(c.current_kg)} → ${formatKg(c.corrected_kg)}`).join('; ')}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <WeightCard
          label="Gross (loaded)"
          original={w.gross_kg}
          effective={w.effective_gross_kg}
          source={w.gross_source}
          at={w.gross_at}
          operator={w.gross_operator_name}
          device={w.gross_device?.code}
          notes={w.gross_notes}
          reading={w.gross_reading}
        />
        <WeightCard
          label="Tare (empty)"
          original={w.tare_kg}
          effective={w.effective_tare_kg}
          source={w.tare_source}
          at={w.tare_at}
          operator={w.tare_operator_name}
          device={w.tare_device?.code}
          notes={w.tare_notes}
          reading={w.tare_reading}
        />
        <Card className="border-brand-200 bg-brand-50/40">
          <CardBody>
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Net cane</p>
            <p className="mt-1 font-mono text-3xl font-bold text-slate-900 tabular-nums">{formatKg(w.net_kg)}</p>
            <p className="text-sm text-slate-600">{kgToQuintals(w.net_kg)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <WeighmentStatusBadge status={w.status} />
              {w.is_corrected && <Badge tone="accent">Corrected</Badge>}
            </div>
            {w.confirmed_at && (
              <p className="mt-2 text-xs text-slate-500">
                Confirmed {formatDateTime(w.confirmed_at)} by {w.confirmed_by_name}
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Corrections" description="Original readings are never changed; approved corrections change the weight used." />
          {w.corrections.length === 0 ? (
            <CardBody className="text-sm text-slate-500">No corrections.</CardBody>
          ) : (
            <ul className="divide-y divide-slate-100">
              {w.corrections.map((c) => (
                <li key={c.id} className="space-y-1 px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {c.field_label}: {formatKg(c.current_kg)} → {formatKg(c.corrected_kg)}
                    </span>
                    <Badge tone={CORRECTION_TONES[c.status]}>{c.status_label}</Badge>
                  </div>
                  <p className="text-slate-600">{c.reason}</p>
                  <p className="text-xs text-slate-500">
                    Requested by {c.requested_by_name}, {formatDateTime(c.requested_at)}
                    {c.decided_by_name && ` · ${c.status_label.toLowerCase()} by ${c.decided_by_name}, ${formatDateTime(c.decided_at)}`}
                    {c.decision_remarks && ` — ${c.decision_remarks}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="History" />
          <CardBody>
            <ol className="space-y-3">
              {w.events.map((e) => (
                <li key={e.id} className="relative pl-5 text-sm">
                  <span className="absolute top-1.5 left-0 size-2 rounded-full bg-brand-500" aria-hidden="true" />
                  <p className="font-medium text-slate-900">{e.label}</p>
                  <p className="text-xs text-slate-500">
                    {formatDateTime(e.created_at)} · {e.actor_label}
                  </p>
                  {e.remarks && <p className="text-xs text-slate-600">{e.remarks}</p>}
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs text-slate-500">
              Delivery{' '}
              <Link to={`/deliveries/${w.delivery.id}`} className="text-brand-700 hover:underline">
                {w.delivery.delivery_number}
              </Link>{' '}
              · {w.delivery.variety_code}
            </p>
          </CardBody>
        </Card>
      </div>

      <CorrectionDialog open={correcting} onClose={() => setCorrecting(false)} weighment={w} />
    </div>
  )
}

function WeightCard(props: {
  label: string
  original: string | null
  effective: string | null
  source: 'DEVICE' | 'MANUAL' | ''
  at: string | null
  operator: string
  device?: string
  notes: string
  reading: ReadingRecord | null
}) {
  const corrected = props.original !== null && props.effective !== null && Number(props.original) !== Number(props.effective)
  return (
    <Card>
      <CardBody className="space-y-1.5">
        <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{props.label}</p>
        <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">{formatKg(props.effective)}</p>
        {corrected && <p className="text-xs text-slate-500">Originally {formatKg(props.original)}</p>}
        {props.at ? (
          <>
            <SourceBadge source={props.source} />
            <p className="text-xs text-slate-500">
              {formatDateTime(props.at)} · {props.device} · {props.operator}
            </p>
            {props.notes && <p className="text-xs text-slate-600">“{props.notes}”</p>}
            {props.reading && (
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer">Original device reading</summary>
                <p className="mt-1 font-mono break-all">{props.reading.raw_frame || '—'}</p>
                <p>Received {formatDateTime(props.reading.received_at)}</p>
                {props.reading.device_timestamp && <p>Device clock {formatDateTime(props.reading.device_timestamp)}</p>}
              </details>
            )}
          </>
        ) : (
          <p className="text-sm text-slate-500">Not weighed yet</p>
        )}
      </CardBody>
    </Card>
  )
}

function CorrectionDialog({ open, onClose, weighment }: { open: boolean; onClose: () => void; weighment: WeighmentDetail }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Request a weight correction"
      description="Someone with approval rights (not you) must approve it before the weight changes."
    >
      {open && <CorrectionForm weighment={weighment} onClose={onClose} />}
    </Modal>
  )
}

function CorrectionForm({ weighment, onClose }: { weighment: WeighmentDetail; onClose: () => void }) {
  const toast = useToast()
  const request = useRequestCorrection(weighment.id)
  const [field, setField] = useState<'GROSS' | 'TARE'>('TARE')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const current = field === 'GROSS' ? weighment.effective_gross_kg : weighment.effective_tare_kg

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!/^\d{1,9}(\.\d{1,3})?$/.test(value.trim()) || Number(value) <= 0) return setError('Enter the corrected weight in kilograms.')
    if (reason.trim().length < 10) return setError('Explain the correction in at least 10 characters.')
    setError(null)
    try {
      await request.mutateAsync({ field, corrected_kg: value.trim(), reason: reason.trim() })
      toast.success('Correction requested', 'It is now waiting for approval.')
      onClose()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <FormField id="corr-field" label="Weight to correct">
        <Select id="corr-field" value={field} onChange={(e) => setField(e.target.value as 'GROSS' | 'TARE')}>
          <option value="TARE">Tare (empty) — now {formatKg(weighment.effective_tare_kg)}</option>
          <option value="GROSS">Gross (loaded) — now {formatKg(weighment.effective_gross_kg)}</option>
        </Select>
      </FormField>
      <FormField id="corr-value" label="Corrected weight (kg)" hint={`Current: ${formatKg(current)}`} required>
        <Input id="corr-value" inputMode="decimal" className="font-mono text-lg" value={value} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      <FormField id="corr-reason" label="Reason" hint="What was wrong and how the right weight is known." required>
        <Textarea id="corr-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={request.isPending}>
          Request correction
        </Button>
      </div>
    </form>
  )
}
