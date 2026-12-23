import { describe, expect, it } from 'vitest'
import { describeArea, formatArea, formatHectares } from './constants'
import { cropSchema, freeArea, landSchema, today } from './schemas'

const crop = (overrides: Record<string, unknown> = {}) => ({
  season: '1',
  variety: '2',
  crop_type: 'PLANT',
  planting_date: '2026-03-01',
  planted_area: '1.5',
  expected_harvest_date: '2027-02-01',
  already_harvested: false,
  harvest_completed_on: '',
  remarks: '',
  ...overrides,
})

describe('area formatting', () => {
  it('drops trailing zeros and lower-cases the unit', () => {
    expect(formatArea('2.5000', 'Acre')).toBe('2.5 acre')
    expect(formatArea(null, 'Acre')).toBe('—')
  })

  it('shows hectares beside other units only', () => {
    expect(describeArea('2.0000', 'Acre', '0.8094')).toBe('2 acre (0.81 ha)')
    expect(describeArea('2.0000', 'Hectare', '2.0000')).toBe('2 hectare')
    expect(describeArea('4.0000', 'Bigha', null)).toBe('4 bigha')
    expect(formatHectares(5.5)).toBe('5.50 ha')
  })

  it('computes the area still free on a plot', () => {
    expect(freeArea('2.5000', ['1.5000', '0.7'])).toBe(0.3)
    expect(freeArea('1', ['2'])).toBe(0)
  })
})

describe('land form', () => {
  const base = { village: '3', survey_number: ' 45 /  2a ', khata_number: '', area: '1.25', area_unit: '1', irrigation_type: '', remarks: '' }

  it('accepts a plot and tidies the survey number', () => {
    const parsed = landSchema.parse(base)
    expect(parsed.survey_number).toBe('45 / 2a')
  })

  it('rejects a zero, negative or over-precise area', () => {
    expect(landSchema.safeParse({ ...base, area: '0' }).success).toBe(false)
    expect(landSchema.safeParse({ ...base, area: '-1' }).success).toBe(false)
    expect(landSchema.safeParse({ ...base, area: '1.23456' }).success).toBe(false)
    expect(landSchema.safeParse({ ...base, village: '' }).success).toBe(false)
  })
})

describe('crop form', () => {
  it('accepts a normal registration', () => {
    expect(cropSchema.safeParse(crop()).success).toBe(true)
  })

  it('needs the harvest after planting and no future planting', () => {
    const backwards = cropSchema.safeParse(crop({ expected_harvest_date: '2026-02-01' }))
    expect(backwards.success).toBe(false)
    expect(backwards.error?.issues[0]?.path).toEqual(['expected_harvest_date'])
    expect(cropSchema.safeParse(crop({ planting_date: '2999-01-01', expected_harvest_date: '2999-12-01' })).success).toBe(false)
  })

  it('needs a completion date for a past crop', () => {
    const missing = cropSchema.safeParse(crop({ already_harvested: true }))
    expect(missing.error?.issues[0]?.path).toEqual(['harvest_completed_on'])
    expect(cropSchema.safeParse(crop({ already_harvested: true, harvest_completed_on: '2026-02-01' })).success).toBe(false)
    expect(cropSchema.safeParse(crop({ already_harvested: true, harvest_completed_on: today() })).success).toBe(true)
  })
})
