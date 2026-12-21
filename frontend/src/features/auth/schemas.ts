import { z } from 'zod'

export const MOBILE_RE = /^[6-9]\d{9}$/

export function normalizeMobile(value: string): string {
  let digits = value.replace(/[\s\-()]/g, '')
  if (digits.startsWith('+91')) digits = digits.slice(3)
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return digits
}

export const mobileSchema = z
  .string()
  .trim()
  .min(1, 'Enter your mobile number')
  .transform(normalizeMobile)
  .refine((v) => MOBILE_RE.test(v), 'Enter a valid 10-digit mobile number')

/** Mirrors the server policy: 8+ characters with at least one letter and one number. */
export const newPasswordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Include at least one letter and one number')

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code')

export const staffLoginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email'),
  password: z.string().min(1, 'Enter your password'),
})

export const farmerPasswordLoginSchema = z.object({
  mobile: mobileSchema,
  password: z.string().min(1, 'Enter your password'),
})

export const farmerOtpRequestSchema = z.object({ mobile: mobileSchema })
export const farmerOtpVerifySchema = z.object({ code: otpSchema })

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username, email or mobile number'),
})

export const resetPasswordSchema = z
  .object({
    identifier: z.string().trim().min(1, 'Enter your username, email or mobile number'),
    code: otpSchema,
    new_password: newPasswordSchema,
    confirm_password: z.string(),
  })
  .refine((d) => d.new_password === d.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match' })

export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, 'Enter your current password'),
    new_password: newPasswordSchema,
    confirm_password: z.string(),
  })
  .refine((d) => d.new_password === d.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match' })
  .refine((d) => d.new_password !== d.current_password, { path: ['new_password'], message: 'Choose a password different from your current one' })

export type StaffLoginValues = z.infer<typeof staffLoginSchema>
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>
