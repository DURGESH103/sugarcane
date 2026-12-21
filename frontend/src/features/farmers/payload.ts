import type { z } from 'zod'
import type { addressSchema, bankSchema, personalSchema } from './schemas'
import type { BankInput, FarmerDetail, FarmerInput } from './types'

type Personal = z.output<typeof personalSchema>
type Address = z.output<typeof addressSchema>
type Bank = z.output<typeof bankSchema>

/** Form values → API payload (ids as numbers, empty date as null). */
export function toFarmerInput(values: Personal & Address): FarmerInput {
  return {
    full_name: values.full_name,
    relation_type: values.relation_type,
    relative_name: values.relative_name,
    email: values.email,
    date_of_birth: values.date_of_birth || null,
    gender: values.gender,
    address_line: values.address_line,
    village: Number(values.village),
    pincode: values.pincode,
  }
}

export function toBankInput(values: Bank): BankInput {
  return {
    account_holder_name: values.account_holder_name,
    account_number: values.account_number,
    ifsc: values.ifsc,
    bank_name: values.bank_name,
    branch_name: values.branch_name,
  }
}

/** A farmer record → edit form values. */
export function fromFarmer(farmer: FarmerDetail) {
  return {
    full_name: farmer.full_name,
    relation_type: farmer.relation_type,
    relative_name: farmer.relative_name,
    date_of_birth: farmer.date_of_birth ?? '',
    gender: farmer.gender,
    email: farmer.email,
    mobile: farmer.mobile,
    address_line: farmer.address_line,
    state: String(farmer.location.state),
    district: String(farmer.location.district),
    taluka: String(farmer.location.taluka),
    village: String(farmer.location.village),
    pincode: farmer.pincode,
  }
}

export const PERSONAL_FIELDS = ['full_name', 'relation_type', 'relative_name', 'date_of_birth', 'gender', 'email'] as const
export const ADDRESS_FIELDS = ['address_line', 'state', 'district', 'taluka', 'village', 'pincode'] as const
export const BANK_FIELDS = ['account_holder_name', 'account_number', 'confirm_account_number', 'ifsc', 'bank_name', 'branch_name'] as const
