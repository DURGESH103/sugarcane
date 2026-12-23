import { z } from 'zod'
import { mobileSchema } from '@/features/auth/schemas'

// Mirrors backend/apps/farmers/validators.py so most mistakes are caught before submitting.
const NAME_FORBIDDEN = /[\d<>{}[\]|\\/;:"@#$%^&*=+_!?~`]/

export const nameSchema = (label: string) =>
  z
    .string()
    .transform((v) => v.split(/\s+/).filter(Boolean).join(' '))
    .refine((v) => v.length >= 2, `${label} must have at least 2 characters`)
    .refine((v) => v.length <= 150, `${label} must have at most 150 characters`)
    .refine((v) => !NAME_FORBIDDEN.test(v), `${label} can contain only letters, spaces, dots, apostrophes and hyphens`)

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code')

export const ifscSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'Enter a valid 11-character IFSC code, for example SBIN0001234')

export const accountNumberSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => /^\d{9,18}$/.test(v), 'Enter the bank account number: 9 to 18 digits')
  .refine((v) => new Set(v).size > 1, 'Enter a real bank account number')

/** Age in whole years on `today` for an ISO date (yyyy-mm-dd). */
export function ageOn(iso: string, today = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const month = today.getMonth() + 1
  return today.getFullYear() - y - (month < m || (month === m && today.getDate() < d) ? 1 : 0)
}

export const dateOfBirthSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid date')
  .refine((v) => v === '' || ageOn(v) >= 0, 'Date of birth cannot be in the future')
  .refine((v) => v === '' || ageOn(v) < 0 || ageOn(v) >= 18, 'Farmers must be at least 18 years old to register')
  .refine((v) => v === '' || ageOn(v) <= 110, 'Check the date of birth')

export const personalSchema = z.object({
  full_name: nameSchema('Full name'),
  relation_type: z.enum(['FATHER', 'HUSBAND']),
  relative_name: nameSchema("Father's or husband's name"),
  date_of_birth: dateOfBirthSchema,
  gender: z.enum(['', 'MALE', 'FEMALE', 'OTHER']),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address'),
})

export const addressSchema = z.object({
  address_line: z
    .string()
    .transform((v) => v.split(/\s+/).filter(Boolean).join(' '))
    .refine((v) => v.length >= 3, 'Enter the house, street or locality')
    .refine((v) => v.length <= 255, 'Use at most 255 characters'),
  state: z.string().min(1, 'Choose the state'),
  district: z.string().min(1, 'Choose the district'),
  taluka: z.string().min(1, 'Choose the taluka'),
  village: z.string().min(1, 'Choose the village'),
  pincode: pincodeSchema,
})

export const bankSchema = z.object({
  account_holder_name: nameSchema('Account holder name'),
  account_number: accountNumberSchema,
  confirm_account_number: z.string(),
  ifsc: ifscSchema,
  bank_name: z
    .string()
    .transform((v) => v.split(/\s+/).filter(Boolean).join(' '))
    .refine((v) => v.length >= 2, 'Enter the bank name'),
  branch_name: z.string().trim().max(120, 'Use at most 120 characters'),
})

/** Confirms the re-typed account number (compared after removing spaces and dashes). */
export const confirmedBankSchema = bankSchema.refine((v) => v.confirm_account_number.replace(/[\s-]/g, '') === v.account_number, {
  message: 'The account numbers do not match',
  path: ['confirm_account_number'],
})

export const staffFarmerSchema = personalSchema
  .extend(addressSchema.shape)
  .extend(bankSchema.shape)
  .extend({ mobile: mobileSchema, approve_now: z.boolean() })
  .refine((v) => v.confirm_account_number.replace(/[\s-]/g, '') === v.account_number, {
    message: 'The account numbers do not match',
    path: ['confirm_account_number'],
  })

export const staffFarmerEditSchema = personalSchema.extend(addressSchema.shape).extend({ mobile: mobileSchema })

export type PersonalValues = z.input<typeof personalSchema>
export type AddressValues = z.input<typeof addressSchema>
export type BankValues = z.input<typeof bankSchema>
export type StaffFarmerValues = z.input<typeof staffFarmerSchema>
export type StaffFarmerEditValues = z.input<typeof staffFarmerEditSchema>

export const reasonSchema = z.object({
  text: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500, 'Use at most 500 characters'),
})

export const remarkSchema = z.object({ text: z.string().trim().max(500, 'Use at most 500 characters') })

/** The only detail a farmer changes directly; everything else goes through a change request. */
export const contactUpdateSchema = z.object({ email: personalSchema.shape.email })
