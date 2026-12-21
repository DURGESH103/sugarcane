import { describe, expect, it } from 'vitest'
import { activeFilterCount, exportParams, filtersFromParams, updateParams } from './filters'

describe('farmer list filters in the URL', () => {
  it('reads filters, ignoring malformed values', () => {
    const f = filtersFromParams(new URLSearchParams('status=PENDING,VERIFIED&district=12&taluka=abc&page=3&bank_verified=false&pending_documents=yes'))
    expect(f).toMatchObject({ page: 3, page_size: 20, status: 'PENDING,VERIFIED', district: 12, taluka: '', bank_verified: 'false', pending_documents: '' })
  })

  it('defaults to page 1 and resets the page whenever a filter changes', () => {
    expect(filtersFromParams(new URLSearchParams('page=-2')).page).toBe(1)
    const next = updateParams(new URLSearchParams('page=4&status=APPROVED'), { district: '7' })
    expect(next.get('page')).toBeNull()
    expect(next.get('district')).toBe('7')
    expect(updateParams(next, { page: '2' }).get('page')).toBe('2')
  })

  it('removes a filter when it is cleared', () => {
    expect(updateParams(new URLSearchParams('status=APPROVED'), { status: '' }).has('status')).toBe(false)
  })

  it('counts active filters other than search and ordering', () => {
    expect(activeFilterCount(new URLSearchParams('search=patil&ordering=full_name&status=APPROVED&district=3'))).toBe(2)
  })

  it('exports with the same filters but without paging', () => {
    const params = exportParams(filtersFromParams(new URLSearchParams('page=5&status=APPROVED&search=patil')))
    expect(params).not.toHaveProperty('page')
    expect(params).not.toHaveProperty('page_size')
    expect(params).toMatchObject({ status: 'APPROVED', search: 'patil', district: undefined })
  })
})
