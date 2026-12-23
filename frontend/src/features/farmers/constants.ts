import type { BadgeTone } from '@/components/ui'
import type { DocumentStatus, DocumentType, FarmerStatus, RegistrationSource } from './types'

export const STATUS_LABELS: Record<FarmerStatus, string> = {
  PENDING: 'Pending review',
  VERIFIED: 'Verified',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  SUSPENDED: 'Suspended',
}

export const STATUS_TONES: Record<FarmerStatus, BadgeTone> = {
  PENDING: 'warning',
  VERIFIED: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  SUSPENDED: 'neutral',
}

export const SOURCE_LABELS: Record<RegistrationSource, string> = {
  SELF: 'Self-registered',
  STAFF: 'Added by staff',
  IMPORT: 'Imported',
}

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  ID_PROOF: 'Identity proof',
  BANK_PROOF: 'Bank passbook or cancelled cheque',
  PHOTO: 'Photograph',
  OTHER: 'Other supporting document',
}

export const DOCUMENT_HINTS: Record<DocumentType, string> = {
  ID_PROOF: 'Voter ID, PAN card, driving licence or ration card. Do not upload your Aadhaar card.',
  BANK_PROOF: 'The page that shows your name, account number and IFSC.',
  PHOTO: 'A clear photo of your face.',
  OTHER: 'Any other supporting document.',
}

export const REQUIRED_DOCUMENTS: DocumentType[] = ['ID_PROOF', 'BANK_PROOF']
export const DOCUMENT_TYPES: DocumentType[] = ['ID_PROOF', 'BANK_PROOF', 'PHOTO', 'OTHER']

export const DOCUMENT_STATUS_TONES: Record<DocumentStatus, BadgeTone> = {
  PENDING: 'warning',
  VERIFIED: 'success',
  REJECTED: 'danger',
}

/** Server limit (FARMERS.DOCUMENT_MAX_BYTES). */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
export const ACCEPTED_DOCUMENT_TYPES = 'image/jpeg,image/png,application/pdf'

/** Statuses a staff user can still act on before a decision. */
export const OPEN_STATUSES: FarmerStatus[] = ['PENDING', 'VERIFIED']

export const CHANGE_FIELD_LABELS: Record<string, string> = {
  full_name: 'Full name',
  relation_type: 'Relation',
  relative_name: "Father's or husband's name",
  mobile: 'Mobile',
  date_of_birth: 'Date of birth',
  gender: 'Gender',
  village: 'Village',
  address_line: 'House, street or locality',
  pincode: 'PIN code',
}

export const CHANGE_STATUS_TONES: Record<'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED', BadgeTone> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
}
