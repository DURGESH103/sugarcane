import { describe, expect, it } from 'vitest'
import { changePasswordSchema, farmerPasswordLoginSchema, mobileSchema, newPasswordSchema, normalizeMobile, resetPasswordSchema } from './schemas'

describe('mobile numbers', () => {
  it.each([
    ['+91 98765 43210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['98765-43210', '9876543210'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeMobile(input)).toBe(expected)
  })

  it.each(['12345', '5876543210', 'abcdefghij', ''])('rejects %s', (input) => {
    expect(mobileSchema.safeParse(input).success).toBe(false)
  })

  it('farmer login form outputs the normalised number', () => {
    expect(farmerPasswordLoginSchema.parse({ mobile: '+91 9876543210', password: 'x' }).mobile).toBe('9876543210')
  })
})

describe('password policy (mirrors the server)', () => {
  it.each(['short1', 'onlyletters', '1234567890'])('rejects %s', (pw) => {
    expect(newPasswordSchema.safeParse(pw).success).toBe(false)
  })
  it('accepts a letter+digit password of 8+ characters', () => {
    expect(newPasswordSchema.safeParse('Harvest2027').success).toBe(true)
  })
  it('requires matching confirmation on reset', () => {
    const result = resetPasswordSchema.safeParse({ identifier: 'u', code: '123456', new_password: 'Harvest2027', confirm_password: 'Harvest2028' })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['confirm_password'])
  })
  it('rejects reusing the current password', () => {
    const result = changePasswordSchema.safeParse({ current_password: 'Harvest2027', new_password: 'Harvest2027', confirm_password: 'Harvest2027' })
    expect(result.success).toBe(false)
  })
  it('requires a 6-digit code', () => {
    expect(resetPasswordSchema.safeParse({ identifier: 'u', code: '12a456', new_password: 'Harvest2027', confirm_password: 'Harvest2027' }).success).toBe(false)
  })
})
