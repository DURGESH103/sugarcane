import { describe, expect, it } from 'vitest'
import type { Me, RoleCode } from '@/features/auth/types'
import { STAFF_NAV, visibleNav } from './navigation'

function user(code: RoleCode, portal: Me['role']['portal'], permissions: string[] = []): Me {
  return {
    id: 1,
    username: 'u',
    full_name: 'U',
    email: null,
    mobile: null,
    role: { code, name: code, portal },
    permissions,
    is_mobile_verified: false,
    must_change_password: false,
    last_login: null,
    password_changed_at: null,
    created_at: '',
  }
}

const labels = (u: Me) =>
  visibleNav(STAFF_NAV, u, (p) => u.role.code === 'SUPER_ADMIN' || u.permissions.includes(p))
    .flatMap((s) => s.items)
    .map((i) => `${i.label}:${i.to}`)

describe('role-based navigation', () => {
  it('super admin sees every administration page', () => {
    expect(labels(user('SUPER_ADMIN', 'ADMIN'))).toEqual([
      'Dashboard:/admin',
      'Overview:/farmers',
      'Farmer list:/farmers/list',
      'Pending registrations:/farmers/pending',
      'Document verification:/farmers/documents',
      'Import farmers:/farmers/import',
      'Villages and talukas:/farmers/locations',
      'Users:/admin/users',
      'Roles & permissions:/admin/roles',
      'Audit trail:/admin/audit-logs',
      'Notifications:/notifications',
      'My profile:/profile',
    ])
  })

  it('factory manager sees what their permissions allow', () => {
    expect(labels(user('FACTORY_MANAGER', 'ADMIN', ['users.view', 'audit.view']))).toEqual([
      'Dashboard:/admin',
      'Users:/admin/users',
      'Audit trail:/admin/audit-logs',
      'Notifications:/notifications',
      'My profile:/profile',
    ])
  })

  it('staff without admin permissions get the staff dashboard only', () => {
    expect(labels(user('ACCOUNTANT', 'STAFF'))).toEqual(['Dashboard:/staff', 'Notifications:/notifications', 'My profile:/profile'])
  })

  it('registration officers get the farmer work queues but not approvals-only pages', () => {
    const officer = labels(user('REGISTRATION_OFFICER', 'STAFF', ['farmers.view', 'farmers.create', 'farmers.update', 'farmers.verify', 'farmers.import']))
    expect(officer).toEqual([
      'Dashboard:/staff',
      'Overview:/farmers',
      'Farmer list:/farmers/list',
      'Pending registrations:/farmers/pending',
      'Document verification:/farmers/documents',
      'Import farmers:/farmers/import',
      'Notifications:/notifications',
      'My profile:/profile',
    ])
  })

  it('an approver without verify permission still reaches pending registrations', () => {
    const manager = labels(user('FACTORY_MANAGER', 'ADMIN', ['farmers.view', 'farmers.approve']))
    expect(manager).toContain('Pending registrations:/farmers/pending')
    expect(manager).not.toContain('Document verification:/farmers/documents')
  })

  it('an individual override reveals the matching page', () => {
    expect(labels(user('ACCOUNTANT', 'STAFF', ['audit.view']))).toContain('Audit trail:/admin/audit-logs')
  })
})
