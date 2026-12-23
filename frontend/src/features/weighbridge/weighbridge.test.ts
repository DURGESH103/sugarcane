import { describe, expect, it } from 'vitest'
import { capturable, formatKg, kgToQuintals, manualWeightProblem, netKg } from './constants'
import { previewFrame } from './frames'

const limits = { capacity_kg: '60000.000', min_weight_kg: '200.000' }

describe('weights', () => {
  it('formats kilograms and quintals', () => {
    expect(formatKg('24560.000')).toBe('24,560 kg')
    expect(kgToQuintals('16440')).toBe('164.40 qtl')
    expect(formatKg(null)).toBe('—')
  })

  it('subtracts without floating-point drift', () => {
    expect(netKg('24560.125', '8120.105')).toBe(16440.02)
    expect(netKg(0.3, 0.1)).toBe(0.2)
  })

  it('checks manual entries the way the server does', () => {
    expect(manualWeightProblem('', limits)).toMatch(/Enter the weight/)
    expect(manualWeightProblem('12,000', limits)).toMatch(/number of kilograms/)
    expect(manualWeightProblem('0', limits)).toMatch(/more than zero/)
    expect(manualWeightProblem('61000', limits)).toMatch(/capacity/)
    expect(manualWeightProblem('150', limits)).toMatch(/minimum/)
    expect(manualWeightProblem('24560', limits, '24000')).toMatch(/less than the gross/)
    expect(manualWeightProblem('8120.5', limits, '24560')).toBeNull()
  })
})

describe('capture readiness', () => {
  const reading = { reading_id: 'r', weight_kg: '24560', is_stable: true, is_valid: true, invalid_reason: '', received_at: '', device_timestamp: null }
  const live = { connection: 'ONLINE' as const, agent_status: 'CONNECTED', agent_message: '', last_seen_at: '', reading }

  it('needs an online agent and a valid, stable reading', () => {
    expect(capturable(live)).toBe(true)
    expect(capturable({ ...live, connection: 'OFFLINE' })).toBe(false)
    expect(capturable({ ...live, reading: { ...reading, is_stable: false } })).toBe(false)
    expect(capturable({ ...live, reading: { ...reading, is_valid: false } })).toBe(false)
    expect(capturable({ ...live, reading: null })).toBe(false)
    expect(capturable(undefined)).toBe(false)
  })
})

describe('frame pattern tester', () => {
  const settings = { pattern: '(?P<stable>ST|US),GS,(?P<weight>[+-]?\\d+)', unit: 'KG' as const, divisor: 10, stable_value: 'ST' }

  it('reads a frame like the agent', () => {
    expect(previewFrame(settings, 'ST,GS,+0245600')).toEqual({ ok: true, message: 'Reads as 24,560 kg · stable' })
    expect(previewFrame({ ...settings, unit: 'TONNE', divisor: 1, pattern: '(?P<weight>\\d+\\.\\d+)t' }, '24.56t').message).toBe('Reads as 24,560 kg')
  })

  it('explains what is wrong', () => {
    expect(previewFrame({ ...settings, pattern: '' }, 'x').ok).toBe(false)
    expect(previewFrame({ ...settings, pattern: '(?P<weight' }, 'x').message).toMatch(/not a valid/)
    expect(previewFrame(settings, 'hello').message).toMatch(/does not match/)
  })
})
