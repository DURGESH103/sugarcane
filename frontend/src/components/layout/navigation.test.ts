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
    photo_updated_at: null,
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
      'Change requests:/farmers/change-requests',
      'Import farmers:/farmers/import',
      'Villages and talukas:/farmers/locations',
      'Land overview:/land',
      'Land records:/land/list',
      'Crops:/land/crops',
      'Varieties and units:/land/masters',
      'Delivery overview:/deliveries',
      'New delivery:/deliveries/new',
      'All deliveries:/deliveries/list',
      'Vehicles:/deliveries/vehicles',
      'Transporters:/deliveries/transporters',
      'Delivery reports:/deliveries/reports',
      'Weighbridge overview:/weighbridge',
      'Weighment desk:/weighbridge/desk',
      'Weighments:/weighbridge/records',
      'Corrections:/weighbridge/corrections',
      'Devices:/weighbridge/devices',
      'Weighbridge reports:/weighbridge/reports',
      'Finance overview:/finance',
      'Cane rates:/finance/rates',
      'Payment calculation:/finance/calculation',
      'Advances:/finance/advances',
      'Deductions:/finance/deductions',
      'Adjustments:/finance/adjustments',
      'Payments:/finance/payments',
      'Outstanding:/finance/outstanding',
      'Farmer ledger:/finance/ledger',
      'Reconciliation:/finance/reconciliation',
      'Report centre:/reports',
      'Complaints:/support',
      'Help content:/support/content',
      'Users:/admin/users',
      'Roles & permissions:/admin/roles',
      'Seasons:/admin/seasons',
      'Audit trail:/admin/audit-logs',
      'Factory details:/admin/settings/factory',
      'Notification settings:/admin/settings/notifications',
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
      'Change requests:/farmers/change-requests',
      'Import farmers:/farmers/import',
      'Report centre:/reports',
      'Notifications:/notifications',
      'My profile:/profile',
    ])
  })

  it('an approver without verify permission still reaches pending registrations', () => {
    const manager = labels(user('FACTORY_MANAGER', 'ADMIN', ['farmers.view', 'farmers.approve']))
    expect(manager).toContain('Pending registrations:/farmers/pending')
    expect(manager).not.toContain('Document verification:/farmers/documents')
  })

  it('weighbridge operators get the delivery desk', () => {
    const operator = labels(
      user('WEIGHBRIDGE_OPERATOR', 'STAFF', ['farmers.view', 'land.view', 'deliveries.view', 'deliveries.create', 'deliveries.update', 'vehicles.manage']),
    )
    expect(operator).toContain('New delivery:/deliveries/new')
    expect(operator).toContain('Vehicles:/deliveries/vehicles')
    expect(operator).toContain('Crops:/land/crops')
    expect(operator).not.toContain('Varieties and units:/land/masters')
    expect(operator).not.toContain('Seasons:/admin/seasons')
  })

  it('an individual override reveals the matching page', () => {
    expect(labels(user('ACCOUNTANT', 'STAFF', ['audit.view']))).toContain('Audit trail:/admin/audit-logs')
  })

  it('complaint handlers get the support inbox; others do not', () => {
    expect(labels(user('ACCOUNTANT', 'STAFF', ['complaints.view']))).toEqual([
      'Dashboard:/staff',
      'Complaints:/support',
      'Help content:/support/content',
      'Notifications:/notifications',
      'My profile:/profile',
    ])
    expect(labels(user('ACCOUNTANT', 'STAFF', ['finance.view']))).not.toContain('Complaints:/support')
  })

  it('reports and settings follow their permissions', () => {
    const operator = labels(user('WEIGHBRIDGE_OPERATOR', 'STAFF', ['weighbridge.view']))
    expect(operator).toContain('Report centre:/reports')
    expect(operator).not.toContain('Notification settings:/admin/settings/notifications')
    const manager = labels(user('FACTORY_MANAGER', 'ADMIN', ['settings.manage']))
    expect(manager).toContain('Factory details:/admin/settings/factory')
    expect(manager).toContain('Notification settings:/admin/settings/notifications')
    expect(manager).not.toContain('Report centre:/reports')
  })
})
