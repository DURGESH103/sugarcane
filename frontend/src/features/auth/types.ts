export type Portal = 'ADMIN' | 'STAFF' | 'FARMER'
export type LoginPortal = 'admin' | 'staff' | 'farmer'

export type RoleCode = 'SUPER_ADMIN' | 'FACTORY_MANAGER' | 'REGISTRATION_OFFICER' | 'WEIGHBRIDGE_OPERATOR' | 'ACCOUNTS_MANAGER' | 'ACCOUNTANT' | 'FARMER'

export interface RoleSummary {
  code: RoleCode
  name: string
  portal: Portal
}

export interface Me {
  id: number
  username: string
  full_name: string
  email: string | null
  mobile: string | null
  role: RoleSummary
  permissions: string[]
  is_mobile_verified: boolean
  must_change_password: boolean
  last_login: string | null
  password_changed_at: string | null
  /** When the profile photo last changed; null when there is none. */
  photo_updated_at: string | null
  created_at: string
}

export interface Session {
  access: string
  access_expires_at: string
  user: Me
}

export interface OtpIssued {
  detail: string
  expires_in: number
  resend_after: number
}

export const PERMISSIONS = {
  USERS_VIEW: 'users.view',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_DEACTIVATE: 'users.deactivate',
  USERS_RESET_PASSWORD: 'users.reset_password',
  USERS_MANAGE_PERMISSIONS: 'users.manage_permissions',
  ROLES_VIEW: 'roles.view',
  ROLES_MANAGE: 'roles.manage',
  AUDIT_VIEW: 'audit.view',
  FARMERS_VIEW: 'farmers.view',
  FARMERS_CREATE: 'farmers.create',
  FARMERS_UPDATE: 'farmers.update',
  FARMERS_VERIFY: 'farmers.verify',
  FARMERS_APPROVE: 'farmers.approve',
  FARMERS_SUSPEND: 'farmers.suspend',
  FARMERS_VIEW_BANK: 'farmers.view_bank',
  FARMERS_IMPORT: 'farmers.import',
  FARMERS_EXPORT: 'farmers.export',
  LOCATIONS_MANAGE: 'locations.manage',
  LAND_VIEW: 'land.view',
  LAND_MANAGE: 'land.manage',
  SEASONS_MANAGE: 'seasons.manage',
  VARIETIES_MANAGE: 'varieties.manage',
  DELIVERIES_VIEW: 'deliveries.view',
  DELIVERIES_CREATE: 'deliveries.create',
  DELIVERIES_UPDATE: 'deliveries.update',
  DELIVERIES_CANCEL: 'deliveries.cancel',
  DELIVERIES_EXPORT: 'deliveries.export',
  VEHICLES_MANAGE: 'vehicles.manage',
  WEIGHBRIDGE_VIEW: 'weighbridge.view',
  WEIGHBRIDGE_WEIGH: 'weighbridge.weigh',
  WEIGHBRIDGE_MANUAL: 'weighbridge.manual',
  WEIGHBRIDGE_CORRECT_REQUEST: 'weighbridge.correct_request',
  WEIGHBRIDGE_CORRECT_APPROVE: 'weighbridge.correct_approve',
  WEIGHBRIDGE_DEVICES: 'weighbridge.devices',
  WEIGHBRIDGE_EXPORT: 'weighbridge.export',
  FINANCE_VIEW: 'finance.view',
  FINANCE_RATES_MANAGE: 'finance.rates_manage',
  FINANCE_RATES_APPROVE: 'finance.rates_approve',
  FINANCE_ENTRIES_MANAGE: 'finance.entries_manage',
  FINANCE_ENTRIES_APPROVE: 'finance.entries_approve',
  FINANCE_PAYMENTS_PREPARE: 'finance.payments_prepare',
  FINANCE_PAYMENTS_APPROVE: 'finance.payments_approve',
  FINANCE_PAYMENTS_RECORD: 'finance.payments_record',
  FINANCE_RECONCILE: 'finance.reconcile',
  FINANCE_EXPORT: 'finance.export',
  COMPLAINTS_VIEW: 'complaints.view',
  COMPLAINTS_MANAGE: 'complaints.manage',
  PORTAL_MANAGE: 'portal.manage',
  SETTINGS_MANAGE: 'settings.manage',
} as const

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]
