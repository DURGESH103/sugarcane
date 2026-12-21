import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { PermissionDef, Role } from './types'

export const roleKeys = { all: ['roles'] as const, permissions: ['permissions'] as const }

export function useRoles(enabled = true) {
  return useQuery({ queryKey: roleKeys.all, queryFn: () => api.get<Role[]>('/roles/'), enabled, staleTime: 5 * 60_000 })
}

export function usePermissionCatalog(enabled = true) {
  return useQuery({ queryKey: roleKeys.permissions, queryFn: () => api.get<PermissionDef[]>('/permissions/'), enabled, staleTime: 10 * 60_000 })
}

export function useUpdateRolePermissions() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, permissions }: { id: number; permissions: string[] }) => api.put<Role>(`/roles/${id}/permissions/`, { permissions }),
    onSuccess: () => qc.invalidateQueries({ queryKey: roleKeys.all }),
  })
}
