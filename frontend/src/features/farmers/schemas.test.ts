import { describe, expect, it } from 'vitest'
import {
  accountNumberSchema,
  ageOn,
  confirmedBankSchema,
  dateOfBirthSchema,
  ifscSchema,
  nameSchema,
  personalSchema,
  pincodeSchema,
  staffFarmerSchema,
} from './schemas'

const firstError = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message

describe('farmer field rules (mirror the server)', () => {
  it('accepts names in any script and tidies spaces', () => {
    expect(nameSchema('Name').parse('  Ganesh   Rao  Patil ')).toBe('Ganesh Rao Patil')
    expect(nameSchema('Name').parse('गणेश पाटील')).toBe('गणेश पाटील')
    expect(nameSchema('Name').parse("D'Souza-Pai Jr.")).toBe("D'Souza-Pai Jr.")
  })

  it('rejects digits, symbols and too-short names', () => {
    expect(firstError(nameSchema('Full name').safeParse('Ganesh 2'))).toMatch(/only letters/)
    expect(firstError(nameSchema('Full name').safeParse('<b>x</b>'))).toMatch(/only letters/)
    expect(firstError(nameSchema('Full name').safeParse('G'))).toBe('Full name must have at least 2 characters')
  })

  it('normalises and checks IFSC codes', () => {
    expect(ifscSchema.parse(' sbin0001234 ')).toBe('SBIN0001234')
    expect(ifscSchema.safeParse('SBIN1001234').success).toBe(false) // fifth character must be 0
    expect(ifscSchema.safeParse('SBI0001234').success).toBe(false)
  })

  it('checks account numbers: 9-18 digits, not all the same', () => {
    expect(accountNumberSchema.parse('1234 5678-9012')).toBe('123456789012')
    expect(accountNumberSchema.safeParse('12345678').success).toBe(false)
    expect(firstError(accountNumberSchema.safeParse('000000000000'))).toBe('Enter a real bank account number')
    expect(accountNumberSchema.safeParse('12345678901234567890').success).toBe(false)
  })

  it('checks PIN codes', () => {
    expect(pincodeSchema.safeParse('416005').success).toBe(true)
    expect(pincodeSchema.safeParse('016005').success).toBe(false)
    expect(pincodeSchema.safeParse('41600').success).toBe(false)
  })

  it('calculates age to the day', () => {
    const today = new Date(2026, 5, 15) // 15 June 2026
    expect(ageOn('2008-06-15', today)).toBe(18)
    expect(ageOn('2008-06-16', today)).toBe(17)
  })

  it('date of birth is optional but must be 18-110 years ago', () => {
    expect(dateOfBirthSchema.safeParse('').success).toBe(true)
    expect(firstError(dateOfBirthSchema.safeParse('2099-01-01'))).toBe('Date of birth cannot be in the future')
    const young = new Date()
    young.setFullYear(young.getFullYear() - 10)
    expect(firstError(dateOfBirthSchema.safeParse(young.toISOString().slice(0, 10)))).toMatch(/at least 18/)
    expect(firstError(dateOfBirthSchema.safeParse('1900-01-01'))).toBe('Check the date of birth')
  })

  it('email is optional and lower-cased', () => {
    const base = { full_name: 'Ganesh Patil', relation_type: 'FATHER', relative_name: 'Rao Patil', date_of_birth: '', gender: '' } as const
    expect(personalSchema.parse({ ...base, email: ' G@Example.COM ' }).email).toBe('g@example.com')
    expect(personalSchema.safeParse({ ...base, email: '' }).success).toBe(true)
    expect(personalSchema.safeParse({ ...base, email: 'not-an-email' }).success).toBe(false)
  })

  it('the re-typed account number must match', () => {
    const bank = {
      account_holder_name: 'Ganesh Patil',
      account_number: '123456789012',
      confirm_account_number: '1234 5678 9012',
      ifsc: 'SBIN0001234',
      bank_name: 'SBI',
      branch_name: '',
    }
    expect(confirmedBankSchema.safeParse(bank).success).toBe(true)
    const mismatch = confirmedBankSchema.safeParse({ ...bank, confirm_account_number: '123456789013' })
    expect(mismatch.success).toBe(false)
    expect(mismatch.error?.issues[0]?.path).toEqual(['confirm_account_number'])
  })

  it('the staff form needs a valid mobile number and a full address', () => {
    const result = staffFarmerSchema.safeParse({
      full_name: 'Ganesh Patil',
      relation_type: 'FATHER',
      relative_name: 'Rao Patil',
      date_of_birth: '',
      gender: '',
      email: '',
      mobile: '12345',
      address_line: 'Main Road',
      state: '1',
      district: '',
      taluka: '',
      village: '',
      pincode: '416005',
      account_holder_name: 'Ganesh Patil',
      account_number: '123456789012',
      confirm_account_number: '123456789012',
      ifsc: 'SBIN0001234',
      bank_name: 'SBI',
      branch_name: '',
      approve_now: false,
    })
    expect(result.success).toBe(false)
    const fields = result.error!.issues.map((i) => i.path[0])
    expect(fields).toEqual(expect.arrayContaining(['mobile', 'district', 'taluka', 'village']))
  })
})
