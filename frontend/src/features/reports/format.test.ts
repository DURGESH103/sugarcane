import { describe, expect, it } from 'vitest'
import { formatCell, isNumeric, reportParams } from './format'

describe('report formatting', () => {
  it('formats each kind without changing the exact value', () => {
    expect(formatCell('123456.50', 'money')).toBe('₹1,23,456.50')
    expect(formatCell('235.5', 'qtl')).toBe('235.50')
    expect(formatCell(1234567, 'int')).toBe('12,34,567')
    expect(formatCell(null, 'money')).toBe('—')
    expect(formatCell('', 'text')).toBe('—')
    expect(formatCell('Approved', 'status')).toBe('Approved')
  })

  it('knows which columns are numbers', () => {
    expect(isNumeric('money') && isNumeric('qtl') && isNumeric('int')).toBe(true)
    expect(isNumeric('text') || isNumeric('date')).toBe(false)
  })

  it('sends only the filters the report accepts', () => {
    expect(reportParams(['date_from', 'village'], { date_from: '2026-04-01', village: '', state: '3', taluka: '9' })).toEqual({
      date_from: '2026-04-01',
    })
  })
})
