import { describe, expect, it } from 'vitest'
import { postLoginPath } from './portal'
import type { Portal } from './types'

const as = (portal: Portal, must_change_password = false) => ({ role: { portal } as never, must_change_password })

describe('postLoginPath', () => {
  it('returns to the page the user asked for', () => {
    expect(postLoginPath(as('ADMIN'), '/admin/audit-logs?action=LOGIN')).toBe('/admin/audit-logs?action=LOGIN')
    expect(postLoginPath(as('STAFF'), '/profile')).toBe('/profile')
    expect(postLoginPath(as('FARMER'), '/farmer/notifications')).toBe('/farmer/notifications')
  })

  it('falls back to the home page without a usable target', () => {
    expect(postLoginPath(as('ADMIN'))).toBe('/admin')
    expect(postLoginPath(as('STAFF'), '/')).toBe('/staff')
    expect(postLoginPath(as('FARMER'), null)).toBe('/farmer')
    expect(postLoginPath(as('STAFF'), '/login')).toBe('/staff')
    expect(postLoginPath(as('ADMIN'), '/admin/login')).toBe('/admin')
  })

  it('never leaves the app', () => {
    expect(postLoginPath(as('ADMIN'), 'https://evil.example')).toBe('/admin')
    expect(postLoginPath(as('ADMIN'), '//evil.example/x')).toBe('/admin')
    expect(postLoginPath(as('ADMIN'), '/\\evil.example')).toBe('/admin')
  })

  it('keeps farmers and staff inside their own portal', () => {
    expect(postLoginPath(as('FARMER'), '/admin/users')).toBe('/farmer')
    expect(postLoginPath(as('STAFF'), '/farmer/profile')).toBe('/staff')
  })

  it('puts a pending password change first', () => {
    expect(postLoginPath(as('ADMIN', true), '/admin/users')).toBe('/change-password')
  })
})
