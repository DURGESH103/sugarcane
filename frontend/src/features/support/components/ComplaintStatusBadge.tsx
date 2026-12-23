import { Badge } from '@/components/ui'
import { COMPLAINT_STATUS_LABELS, COMPLAINT_STATUS_TONES } from '../constants'
import type { ComplaintStatus } from '../types'

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return (
    <Badge tone={COMPLAINT_STATUS_TONES[status]} dot>
      {COMPLAINT_STATUS_LABELS[status]}
    </Badge>
  )
}
