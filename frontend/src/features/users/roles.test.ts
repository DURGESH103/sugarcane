import { describe, expect, it } from 'vitest'
import { newPasswordSchema } from '@/features/auth/schemas'
import { generateTempPassword } from './roles'

describe('generateTempPassword', () => {
  it('always satisfies the password policy', () => {
    for (let i = 0; i < 200; i++) {
      const pw = generateTempPassword()
      expect(pw).toHaveLength(12)
      expect(newPasswordSchema.safeParse(pw).success).toBe(true)
    }
  })
})
