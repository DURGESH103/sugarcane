import { Badge } from '@/components/ui'
import { DOCUMENT_STATUS_TONES, STATUS_LABELS, STATUS_TONES } from '../constants'
import type { DocumentStatus, FarmerStatus } from '../types'

export function FarmerStatusBadge({ status }: { status: FarmerStatus }) {
  return (
    <Badge tone={STATUS_TONES[status]} dot>
      {STATUS_LABELS[status]}
    </Badge>
  )
}

export function DocumentStatusBadge({ status, label }: { status: DocumentStatus; label?: string }) {
  return <Badge tone={DOCUMENT_STATUS_TONES[status]}>{label ?? { PENDING: 'Awaiting review', VERIFIED: 'Verified', REJECTED: 'Rejected' }[status]}</Badge>
}
