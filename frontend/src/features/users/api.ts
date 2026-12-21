import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { CreateUserInput, PermissionOverride, UpdateUserInput, UserDetail, UserFilters, UserListItem } from './types'

export const userKeys = {
  all: ['users'] as const,
  list: (filters: UserFilters) => ['users', 'list', filters] as const,
  detail: (id: number) => ['users', 'detail', id] as const,
  overrides: (id: number) => ['users', 'overrides', id] as const,
  count: (params: Record<string, string>) => ['users', 'count', params] as const,
}

export function useUsers(filters: UserFilters) {
  return useQuery({
    queryKey: userKeys.list(filters),
    queryFn: () => api.page<UserListItem>('/users/', { ...filters }),
    placeholderData: (prev) => prev,
  })
}

/** Total number of users matching a filter (uses the list endpoint with page_size=1). */
export function useUserCount(params: Record<string, string>, enabled = true) {
  return useQuery({
    queryKey: userKeys.count(params),
    queryFn: async () => (await api.page<UserListItem>('/users/', { ...params, page_size: 1 })).pagination.total,
    enabled,
  })
}

export function useUser(id: number | null) {
  return useQuery({ queryKey: userKeys.detail(id ?? 0), queryFn: () => api.get<UserDetail>(`/users/${id}/`), enabled: id !== null })
}

function useInvalidateUsers() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: userKeys.all })
}

export function useCreateUser() {
  const invalidate = useInvalidateUsers()
  return useMutation({ mutationFn: (input: CreateUserInput) => api.post<UserDetail>('/users/', input), onSuccess: invalidate })
}

export function useUpdateUser() {
  const invalidate = useInvalidateUsers()
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateUserInput & { id: number }) => api.patch<UserDetail>(`/users/${id}/`, input),
    onSuccess: invalidate,
  })
}

export function useSetActive() {
  const invalidate = useInvalidateUsers()
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => api.post<UserDetail>(`/users/${id}/${active ? 'activate' : 'deactivate'}/`),
    onSuccess: invalidate,
  })
}

export function useSetPassword() {
  return useMutation({
    mutationFn: ({ id, password, require_change }: { id: number; password: string; require_change: boolean }) =>
      api.post<{ detail: string }>(`/users/${id}/set-password/`, { password, require_change }),
  })
}

export function useOverrides(id: number | null) {
  return useQuery({ queryKey: userKeys.overrides(id ?? 0), queryFn: () => api.get<PermissionOverride[]>(`/users/${id}/permissions/`), enabled: id !== null })
}

export function useSaveOverrides() {
  const invalidate = useInvalidateUsers()
  return useMutation({
    mutationFn: ({ id, overrides }: { id: number; overrides: { permission: string; effect: 'ALLOW' | 'DENY'; reason?: string }[] }) =>
      api.put<PermissionOverride[]>(`/users/${id}/permissions/`, { overrides }),
    onSuccess: invalidate,
  })
}
