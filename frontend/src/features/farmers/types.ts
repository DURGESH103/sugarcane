import type { LocationSummary } from '@/features/locations/types'

export type FarmerStatus = 'PENDING' | 'VERIFIED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED'
export type RegistrationSource = 'SELF' | 'STAFF' | 'IMPORT'
export type RelationType = 'FATHER' | 'HUSBAND'
export type Gender = '' | 'MALE' | 'FEMALE' | 'OTHER'
export type DocumentType = 'ID_PROOF' | 'BANK_PROOF' | 'PHOTO' | 'OTHER'
export type DocumentStatus = 'PENDING' | 'VERIFIED' | 'REJECTED'

export interface FarmerListItem {
  id: number
  farmer_code: string | null
  application_ref: string
  full_name: string
  relation_type: RelationType
  relative_name: string
  mobile: string
  village: number
  village_name: string
  taluka_name: string
  district_name: string
  status: FarmerStatus
  status_label: string
  source: RegistrationSource
  source_label: string
  registered_at: string
  pending_documents: number
  bank_verified: boolean
  has_possible_duplicates: boolean
}

export interface BankAccount {
  account_holder_name: string
  account_number_masked: string
  account_last4: string
  ifsc: string
  bank_name: string
  branch_name: string
  is_verified: boolean
  verified_by_name: string | null
  verified_at: string | null
  updated_at: string
}

export interface FarmerDocument {
  id: number
  doc_type: DocumentType
  doc_type_label: string
  original_name: string
  content_type: string
  size: number
  status: DocumentStatus
  status_label: string
  remarks: string
  reviewed_by_name: string | null
  reviewed_at: string | null
  created_at: string
}

export interface QueuedDocument extends FarmerDocument {
  farmer: { id: number; full_name: string; farmer_code: string | null; application_ref: string; status: FarmerStatus; village_name: string }
}

export interface Requirement {
  code: string
  message: string
}

export interface FarmerDetail {
  id: number
  farmer_code: string | null
  application_ref: string
  full_name: string
  relation_type: RelationType
  relation_type_label: string
  relative_name: string
  mobile: string
  is_mobile_verified: boolean
  email: string
  date_of_birth: string | null
  gender: Gender
  gender_label: string
  address_line: string
  pincode: string
  location: LocationSummary
  status: FarmerStatus
  status_label: string
  status_reason: string
  source: RegistrationSource
  source_label: string
  registered_at: string
  created_by_name: string | null
  verified_by_name: string | null
  verified_at: string | null
  decided_by_name: string | null
  decided_at: string | null
  bank_account: BankAccount | null
  documents: FarmerDocument[]
  has_portal_account: boolean
  has_possible_duplicates: boolean
  possible_duplicate_ids: number[]
  duplicates_remark: string
  duplicates_cleared_at: string | null
  requirements: Requirement[]
  updated_at: string
}

export interface StatusHistoryEntry {
  id: number
  from_status: FarmerStatus | ''
  from_status_label: string
  to_status: FarmerStatus
  to_status_label: string
  actor_label: string
  remarks: string
  created_at: string
}

export interface DuplicateMatch {
  id: number
  farmer_code: string | null
  application_ref: string
  full_name: string
  relative_name: string
  mobile: string
  date_of_birth: string | null
  village_name: string
  taluka_name: string
  status: FarmerStatus
  status_label: string
}

export interface DuplicateReport {
  matches: DuplicateMatch[]
  reviewed_ids: number[]
  needs_review: boolean
  remark: string
}

export interface FarmerStats {
  by_status: Record<FarmerStatus, number>
  total: number
  pending_documents: number
  needs_duplicate_review: number
  registered_last_30_days: number
  self_registered_last_30_days: number
}

export interface FarmerFilters {
  page: number
  page_size: number
  search?: string
  status?: string
  source?: RegistrationSource | ''
  district?: number | ''
  taluka?: number | ''
  village?: number | ''
  registered_from?: string
  registered_to?: string
  bank_verified?: 'true' | 'false' | ''
  pending_documents?: 'true' | ''
  needs_duplicate_review?: 'true' | ''
  ordering?: string
}

/** Personal + address fields sent by staff forms and the registration wizard. */
export interface FarmerInput {
  full_name: string
  relation_type: RelationType
  relative_name: string
  email: string
  date_of_birth: string | null
  gender: Gender
  address_line: string
  village: number
  pincode: string
}

export interface BankInput {
  account_holder_name: string
  account_number: string
  ifsc: string
  bank_name: string
  branch_name: string
}

export interface StaffFarmerCreateInput extends FarmerInput, BankInput {
  mobile: string
  approve_now: boolean
}

export interface ImportError {
  row: number
  field: string
  message: string
}

export interface ImportReport {
  total_rows: number
  valid_rows: number
  error_rows: number
  errors: ImportError[]
  preview: { row: number; farmer_code: string | null; full_name: string; mobile: string; village: string }[]
  imported: number
  committed: boolean
}

/** The signed-in farmer's own record (no internal review details). */
export interface OwnFarmerProfile {
  farmer_code: string | null
  application_ref: string
  full_name: string
  relation_type: RelationType
  relation_type_label: string
  relative_name: string
  mobile: string
  email: string
  date_of_birth: string | null
  gender: Gender
  gender_label: string
  address_line: string
  pincode: string
  location: LocationSummary
  status: FarmerStatus
  status_label: string
  registered_at: string
  decided_at: string | null
  bank_account: Pick<BankAccount, 'account_holder_name' | 'account_number_masked' | 'ifsc' | 'bank_name' | 'branch_name' | 'is_verified'> | null
  documents: Omit<FarmerDocument, 'reviewed_by_name' | 'reviewed_at'>[]
}

export type ChangeRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'

/** Values are as stored: dates as yyyy-mm-dd, the village as its id (names in village_names). */
export type ChangeValues = Partial<
  Record<
    'full_name' | 'relation_type' | 'relative_name' | 'mobile' | 'date_of_birth' | 'gender' | 'village' | 'address_line' | 'pincode',
    string | number | null
  >
>

export interface ChangeRequest {
  id: number
  number: string
  changes: ChangeValues
  current: ChangeValues & { bank?: { account_holder_name: string; last4: string; ifsc: string; bank_name: string } }
  bank_details: { account_holder_name?: string; ifsc?: string; bank_name?: string; branch_name?: string; last4?: string }
  reason: string
  document_id: number | null
  document_status: string
  status: ChangeRequestStatus
  status_label: string
  created_at: string
  decided_at: string | null
  decision_remarks: string
  village_names: Record<string, string>
  // Staff view only
  farmer?: { id: number; farmer_code: string | null; full_name: string; mobile: string; status: FarmerStatus }
  decided_by_name?: string
}

export interface ChangeRequestInput {
  full_name?: string
  relation_type?: RelationType
  relative_name?: string
  mobile?: string
  date_of_birth?: string | null
  gender?: Gender
  village?: number
  address_line?: string
  pincode?: string
  account_holder_name?: string
  account_number?: string
  ifsc?: string
  bank_name?: string
  branch_name?: string
  reason: string
}
