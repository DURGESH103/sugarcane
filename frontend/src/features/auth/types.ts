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
} as const

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]
