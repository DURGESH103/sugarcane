import { Badge } from '@/components/ui'
import { CALIBRATION_LABELS, CALIBRATION_TONES, CONNECTION_LABELS, CONNECTION_TONES, WEIGHMENT_STATUS_LABELS, WEIGHMENT_STATUS_TONES } from '../constants'
import type { CalibrationState, ConnectionState, WeighmentStatus } from '../types'

export function ConnectionBadge({ state }: { state: ConnectionState }) {
  return (
    <Badge tone={CONNECTION_TONES[state]} dot>
      {CONNECTION_LABELS[state]}
    </Badge>
  )
}

export function CalibrationBadge({ state }: { state: CalibrationState }) {
  return <Badge tone={CALIBRATION_TONES[state]}>{CALIBRATION_LABELS[state]}</Badge>
}

export function WeighmentStatusBadge({ status }: { status: WeighmentStatus }) {
  return (
    <Badge tone={WEIGHMENT_STATUS_TONES[status]} dot>
      {WEIGHMENT_STATUS_LABELS[status]}
    </Badge>
  )
}

export function SourceBadge({ source }: { source: 'DEVICE' | 'MANUAL' | '' }) {
  if (!source) return null
  return source === 'MANUAL' ? <Badge tone="warning">Manual entry</Badge> : <Badge tone="info">Weighbridge</Badge>
}
