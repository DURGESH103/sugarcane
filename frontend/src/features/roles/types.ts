import type { Portal, RoleCode } from '@/features/auth/types'

export interface Role {
  id: number
  code: RoleCode
  name: string
  description: string
  portal: Portal
  is_system: boolean
  permissions: string[]
  user_count: number
  editable: boolean
}

export interface PermissionDef {
  code: string
  module: string
  name: string
  description: string
}
