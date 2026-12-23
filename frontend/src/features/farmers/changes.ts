import type { ChangeRequestInput, Gender, OwnFarmerProfile, RelationType } from './types'

/** What the change-request form produces (after validation). */
export interface ChangeFormOutput {
  full_name: string
  relation_type: RelationType
  relative_name: string
  mobile: string
  date_of_birth: string
  gender: Gender
  village: string
  address_line: string
  pincode: string
  change_bank: boolean
  account_holder_name: string
  account_number: string
  ifsc: string
  bank_name: string
  branch_name: string
}

/** Builds the request from the fields whose value differs from the current record. */
export function changedFields(profile: OwnFarmerProfile, v: ChangeFormOutput): Omit<ChangeRequestInput, 'reason'> {
  const out: Omit<ChangeRequestInput, 'reason'> = {}
  if (v.full_name !== profile.full_name) out.full_name = v.full_name
  if (v.relation_type !== profile.relation_type) out.relation_type = v.relation_type
  if (v.relative_name !== profile.relative_name) out.relative_name = v.relative_name
  if (v.mobile !== profile.mobile) out.mobile = v.mobile
  if ((v.date_of_birth || null) !== (profile.date_of_birth || null)) out.date_of_birth = v.date_of_birth || null
  if (v.gender !== profile.gender) out.gender = v.gender
  if (Number(v.village) !== profile.location.village) out.village = Number(v.village)
  if (v.address_line !== profile.address_line) out.address_line = v.address_line
  if (v.pincode !== profile.pincode) out.pincode = v.pincode
  if (v.change_bank) {
    out.account_holder_name = v.account_holder_name
    out.account_number = v.account_number
    out.ifsc = v.ifsc
    out.bank_name = v.bank_name
    out.branch_name = v.branch_name
  }
  return out
}
