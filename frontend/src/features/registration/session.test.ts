import { afterEach, describe, expect, it } from 'vitest'
import { clearDraft, clearToken, loadDraft, loadToken, saveDraft, saveToken } from './session'

afterEach(() => {
  clearDraft()
  clearToken()
})

describe('registration progress', () => {
  it('keeps personal and address details, never bank numbers', () => {
    saveDraft('9812345678', {
      full_name: 'Ganesh Patil',
      village: '12',
      account_number: '123456789012',
      confirm_account_number: '123456789012',
      ifsc: 'SBIN0001234',
    })
    const raw = localStorage.getItem('sc-registration-draft')!
    expect(raw).not.toContain('123456789012')
    expect(raw).not.toContain('SBIN0001234')
    expect(loadDraft('9812345678')).toEqual({ full_name: 'Ganesh Patil', village: '12' })
  })

  it('gives a draft only to the same mobile number, for a week', () => {
    const now = Date.now()
    saveDraft('9812345678', { full_name: 'Ganesh Patil' }, now)
    expect(loadDraft('9898989898', now)).toBeNull()
    expect(loadDraft('9812345678', now + 8 * 24 * 3600 * 1000)).toBeNull()
  })

  it('drops a verification token that is about to expire', () => {
    const now = Date.now()
    saveToken({ mobile: '9812345678', token: 't', expiresAt: now + 30_000 })
    expect(loadToken(now)).toBeNull()
    saveToken({ mobile: '9812345678', token: 't', expiresAt: now + 30 * 60_000 })
    expect(loadToken(now)?.token).toBe('t')
  })
})
