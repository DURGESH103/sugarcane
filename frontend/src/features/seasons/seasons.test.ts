import { describe, expect, it } from 'vitest'
import { seasonSchema, suggestSeasonCode } from './schemas'

describe('seasons', () => {
  it('suggests a short code from the season name', () => {
    expect(suggestSeasonCode('2026-27')).toBe('2627')
    expect(suggestSeasonCode('2026 - 2027')).toBe('2627')
    expect(suggestSeasonCode('Rabi special')).toBe('RABISPEC')
  })

  it('upper-cases the code and checks the dates', () => {
    const ok = seasonSchema.parse({ name: '2026-27', code: 'ab12', start_date: '2026-10-01', end_date: '2027-04-30', remarks: '' })
    expect(ok.code).toBe('AB12')
    const backwards = seasonSchema.safeParse({ name: '2026-27', code: '2627', start_date: '2027-10-01', end_date: '2027-04-30', remarks: '' })
    expect(backwards.error?.issues[0]?.path).toEqual(['end_date'])
    expect(seasonSchema.safeParse({ name: '2026-27', code: 'A-1', start_date: '2026-10-01', end_date: '2027-04-30', remarks: '' }).success).toBe(false)
  })
})
