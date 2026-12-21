import { z } from 'zod'
import { mobileSchema, newPasswordSchema, normalizeMobile, MOBILE_RE } from '@/features/auth/schemas'

const optionalMobile = z
  .string()
  .trim()
  .transform(normalizeMobile)
  .refine((v) => v === '' || MOBILE_RE.test(v), 'Enter a valid 10-digit mobile number')

const optionalEmail = z.union([z.literal(''), z.email('Enter a valid email address')])

const base = {
  full_name: z.string().trim().min(2, 'Enter the full name').max(150),
  role: z.string().min(1, 'Choose a role'),
  username: z.string().trim(),
  email: optionalEmail,
  mobile: optionalMobile,
}

function contactRules(values: { role: string; username: string; email: string; mobile: string }, ctx: z.RefinementCtx, requireUsername: boolean) {
  if (values.role === 'FARMER') {
    if (!values.mobile) ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'A mobile number is required for farmers' })
    return
  }
  if (requireUsername) {
    if (!values.username) ctx.addIssue({ code: 'custom', path: ['username'], message: 'Enter a username' })
    else if (!/^[a-zA-Z][a-zA-Z0-9._-]{2,49}$/.test(values.username))
      ctx.addIssue({ code: 'custom', path: ['username'], message: '3–50 characters, starting with a letter (letters, digits, . _ -)' })
  }
  if (!values.email && !values.mobile) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Add an email or mobile number for password recovery' })
}

export const createUserSchema = z
  .object({ ...base, password: newPasswordSchema, must_change_password: z.boolean() })
  .superRefine((v, ctx) => contactRules(v, ctx, true))

export const editUserSchema = z.object(base).superRefine((v, ctx) => contactRules(v, ctx, false))

export const setPasswordSchema = z.object({ password: newPasswordSchema, require_change: z.boolean() })

export type CreateUserValues = z.infer<typeof createUserSchema>
export type EditUserValues = z.infer<typeof editUserSchema>

export { mobileSchema }
