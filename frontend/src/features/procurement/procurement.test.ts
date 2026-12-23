import { afterEach, describe, expect, it, vi } from 'vitest'
import { displayRegistration, formatQuintals, formatTonnes, newRequestId, normalizeRegistration } from './constants'
import { deliveryExtrasSchema, optionalMobile, vehicleSchema } from './schemas'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('weights', () => {
  it('shows kilograms as quintals and tonnes', () => {
    expect(formatQuintals('12345.500')).toBe('123.46 qtl')
    expect(formatTonnes(12345.5)).toBe('12.35 t')
    expect(formatQuintals(null)).toBe('—')
  })
})

describe('vehicle numbers', () => {
  it('normalises the way the server stores them', () => {
    expect(normalizeRegistration('br 22 ab-1234')).toBe('BR22AB1234')
    expect(normalizeRegistration('mh.09/x.1')).toBe('MH09X1')
  })

  it('spaces the usual pattern for reading', () => {
    expect(displayRegistration('BR22AB1234')).toBe('BR 22 AB 1234')
    expect(displayRegistration('UP3212')).toBe('UP 32 12')
    expect(displayRegistration('CART7')).toBe('CART7')
  })

  it('validates in the form', () => {
    expect(
      vehicleSchema.parse({ registration_number: 'br 22 ab 1234', vehicle_type: 'TRUCK', transporter: '', owner_name: '', remarks: '', is_active: true })
        .registration_number,
    ).toBe('BR22AB1234')
    expect(
      vehicleSchema.safeParse({ registration_number: 'B@1', vehicle_type: 'TRUCK', transporter: '', owner_name: '', remarks: '', is_active: true }).success,
    ).toBe(false)
  })
})

describe('delivery details', () => {
  it('cleans optional mobiles and upper-cases slips', () => {
    expect(optionalMobile.parse('+91 98765 43210')).toBe('9876543210')
    expect(optionalMobile.parse('')).toBe('')
    expect(optionalMobile.safeParse('12345').success).toBe(false)
    expect(deliveryExtrasSchema.parse({ driver_name: ' Ram ', driver_mobile: '', slip_number: 's-1', remarks: '' }).slip_number).toBe('S-1')
  })
})

describe('request ids', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('are unique v4 UUIDs', () => {
    const a = newRequestId()
    expect(a).toMatch(UUID)
    expect(newRequestId()).not.toBe(a)
  })

  it('work without crypto.randomUUID (plain-HTTP mobile browsers)', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a) })
    expect(newRequestId()).toMatch(UUID)
  })
})
