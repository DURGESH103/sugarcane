import { Badge } from '@/components/ui'
import { CROP_STATUS_LABELS, CROP_STATUS_TONES } from '../constants'
import type { CropStatus } from '../types'

export function CropStatusBadge({ status }: { status: CropStatus }) {
  return (
    <Badge tone={CROP_STATUS_TONES[status]} dot>
      {CROP_STATUS_LABELS[status]}
    </Badge>
  )
}
