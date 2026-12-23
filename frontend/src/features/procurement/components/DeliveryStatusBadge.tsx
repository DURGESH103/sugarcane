import { Badge } from '@/components/ui'
import { DELIVERY_STATUS_LABELS, DELIVERY_STATUS_TONES, WEIGHMENT_LABELS } from '../constants'
import type { DeliveryStatus, WeighmentStatus } from '../types'

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  return (
    <Badge tone={DELIVERY_STATUS_TONES[status]} dot>
      {DELIVERY_STATUS_LABELS[status]}
    </Badge>
  )
}

export function WeighmentBadge({ status }: { status: WeighmentStatus }) {
  const tone = status === 'COMPLETED' ? 'success' : status === 'NOT_REQUIRED' ? 'neutral' : 'warning'
  return <Badge tone={tone}>{WEIGHMENT_LABELS[status]}</Badge>
}
