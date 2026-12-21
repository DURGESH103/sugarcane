import type { DocumentStatus, DocumentType, FarmerStatus } from '@/features/farmers/types'

export interface ApplicationSummary {
  application_ref: string
  farmer_code: string | null
  status: FarmerStatus
  status_label: string
  registered_at: string
  reason: string
  documents: { doc_type: DocumentType; label: string; status: DocumentStatus; remarks: string }[]
}

export interface RegistrationVerified {
  registration_token: string
  expires_in: number
  application: ApplicationSummary | null
}
