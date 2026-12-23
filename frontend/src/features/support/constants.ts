import type { BadgeTone } from '@/components/ui'
import type { ComplaintCategory, ComplaintStatus } from './types'

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
}

export const COMPLAINT_STATUS_TONES: Record<ComplaintStatus, BadgeTone> = {
  OPEN: 'warning',
  IN_PROGRESS: 'info',
  RESOLVED: 'success',
  CLOSED: 'neutral',
}

/** Same order and wording as the server's fixed list. */
export const COMPLAINT_CATEGORIES: { value: ComplaintCategory; label: string }[] = [
  { value: 'PAYMENT', label: 'Payment' },
  { value: 'WEIGHMENT', label: 'Weighment' },
  { value: 'DELIVERY', label: 'Delivery' },
  { value: 'PROFILE', label: 'Registration or profile' },
  { value: 'LAND', label: 'Land or crop' },
  { value: 'OTHER', label: 'Other' },
]

/** Photos or PDFs per message; the server enforces the same limit. */
export const MAX_ATTACHMENTS = 3

export const isOpenStatus = (status: ComplaintStatus) => status === 'OPEN' || status === 'IN_PROGRESS'
