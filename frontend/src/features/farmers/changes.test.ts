import { describe, expect, it } from 'vitest'
import { changedFields, type ChangeFormOutput } from './changes'
import type { OwnFarmerProfile } from './types'

const profile = {
  full_name: 'Ganesh Patil',
  relation_type: 'FATHER',
  relative_name: 'Rao Patil',
  mobile: '9812345678',
  date_of_birth: null,
  gender: '',
  address_line: 'Main Road',
  pincode: '416005',
  location: { village: 4, village_name: 'Uchgaon', taluka: 1, taluka_name: '', district: 1, district_name: '', state: 1, state_name: '' },
} as unknown as OwnFarmerProfile

const same: ChangeFormOutput = {
  full_name: 'Ganesh Patil',
  relation_type: 'FATHER',
  relative_name: 'Rao Patil',
  mobile: '9812345678',
  date_of_birth: '',
  gender: '',
  village: '4',
  address_line: 'Main Road',
  pincode: '416005',
  change_bank: false,
  account_holder_name: '',
  account_number: '',
  ifsc: '',
  bank_name: '',
  branch_name: '',
}

describe('changedFields', () => {
  it('sends nothing when the form still holds the current record', () => {
    expect(changedFields(profile, same)).toEqual({})
  })

  it('sends only what differs, the village as a number and an empty date as null', () => {
    expect(changedFields(profile, { ...same, full_name: 'Ganesh R. Patil', village: '9', date_of_birth: '1980-05-01' })).toEqual({
      full_name: 'Ganesh R. Patil',
      village: 9,
      date_of_birth: '1980-05-01',
    })
  })

  it('sends the whole bank account only when a bank change is asked for', () => {
    const bank = { account_holder_name: 'Ganesh Patil', account_number: '123456789012', ifsc: 'SBIN0001234', bank_name: 'SBI', branch_name: '' }
    expect(changedFields(profile, { ...same, ...bank })).toEqual({})
    expect(changedFields(profile, { ...same, ...bank, change_bank: true })).toEqual(bank)
  })
})
