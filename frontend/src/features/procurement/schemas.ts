import { z } from 'zod'
import { normalizeRegistration } from './constants'

export const vehicleSchema = z.object({
  registration_number: z
    .string()
    .trim()
    .transform(normalizeRegistration)
    .pipe(z.string().regex(/^[A-Z0-9]{4,15}$/, 'Enter 4 to 15 letters and digits, for example BR22AB1234')),
  vehicle_type: z.enum(['TRUCK', 'TRACTOR_TROLLEY', 'BULLOCK_CART', 'OTHER'], { message: 'Choose the vehicle type' }),
  transporter: z.string(),
  owner_name: z.string().trim().max(150, 'Use at most 150 characters'),
  remarks: z.string().trim().max(500, 'Use at most 500 characters'),
  is_active: z.boolean(),
})

const MOBILE = /^[6-9]\d{9}$/

/** Optional 10-digit mobile: blank is allowed; +91 and spaces are removed. */
export const optionalMobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .refine((v) => v === '' || MOBILE.test(v), 'Enter a valid 10-digit mobile number')

export const deliveryExtrasSchema = z.object({
  driver_name: z.string().trim().max(150, 'Use at most 150 characters'),
  driver_mobile: optionalMobile,
  slip_number: z
    .string()
    .trim()
    .max(40, 'Use at most 40 characters')
    .transform((v) => v.toUpperCase()),
  remarks: z.string().trim().max(500, 'Use at most 500 characters'),
})
