import type { Portal, RoleCode, RoleSummary } from '@/features/auth/types'

export interface UserListItem {
  id: number
  username: string
  full_name: string
  email: string | null
  mobile: string | null
  role: RoleSummary
  is_active: boolean
  is_locked: boolean
  must_change_password: boolean
  last_login: string | null
  photo_updated_at: string | null
  created_at: string
}

export interface UserDetail extends UserListItem {
  is_mobile_verified: boolean
  permissions: string[]
  password_changed_at: string | null
  deactivated_at: string | null
  created_by: string | null
  updated_at: string
}

export interface UserFilters {
  page: number
  page_size: number
  search?: string
  role?: RoleCode | ''
  is_active?: 'true' | 'false' | ''
  portal?: Portal | ''
}

export interface PermissionOverride {
  permission: string
  effect: 'ALLOW' | 'DENY'
  reason: string
  granted_by: string | null
  created_at: string
}

export interface CreateUserInput {
  full_name: string
  role: RoleCode
  username?: string
  email?: string | null
  mobile?: string | null
  password: string
  must_change_password: boolean
}

export type UpdateUserInput = Partial<Pick<CreateUserInput, 'full_name' | 'role' | 'email' | 'mobile'>>
