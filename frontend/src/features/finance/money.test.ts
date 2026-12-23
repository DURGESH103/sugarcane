import { describe, expect, it } from 'vitest'
import { amountProblem, compareMoney, formatRupees, signedRupees, toPaise } from './money'

describe('money', () => {
  it('formats rupees the Indian way', () => {
    expect(formatRupees('5589600.5')).toBe('₹55,89,600.50')
    expect(formatRupees(null)).toBe('—')
    expect(signedRupees('500')).toBe('+ ₹500.00')
    expect(signedRupees('-1250.5')).toBe('− ₹1,250.50')
  })

  it('compares amounts exactly in paise', () => {
    expect(toPaise('89896.1')).toBe(8989610)
    expect(toPaise('-0.05')).toBe(-5)
    expect(compareMoney('0.30', '0.3')).toBe(0)
    expect(compareMoney('1000.01', '1000')).toBe(1)
    expect(compareMoney('0.1', '0.2')).toBe(-1)
  })

  it('checks amount input', () => {
    expect(amountProblem('')).toMatch(/Enter the amount/)
    expect(amountProblem('12.345')).toMatch(/two decimals/)
    expect(amountProblem('0')).toMatch(/more than zero/)
    expect(amountProblem('1,250.50')).toBeNull()
    expect(amountProblem('89896.01', '89896.00')).toMatch(/more than ₹89,896.00/)
    expect(amountProblem('89896.00', '89896.00')).toBeNull()
  })
})
