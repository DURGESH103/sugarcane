import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { AppNotification } from './types'

export const notificationKeys = {
  all: ['notifications'] as const,
  list: (params: Record<string, unknown>) => ['notifications', 'list', params] as const,
  unread: ['notifications', 'unread'] as const,
}

export function useUnreadCount() {
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: () => api.get<{ unread: number }>('/notifications/unread-count/'),
    refetchInterval: 60_000,
    select: (d) => d.unread,
  })
}

export function useNotifications(params: { page?: number; page_size?: number; unread?: boolean }) {
  return useQuery({
    queryKey: notificationKeys.list(params),
    queryFn: () => api.page<AppNotification>('/notifications/', { page: params.page, page_size: params.page_size, unread: params.unread ? 'true' : undefined }),
    placeholderData: (prev) => prev,
  })
}

export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<AppNotification>(`/notifications/${id}/read/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
  })
}

export function useMarkAllRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<{ updated: number }>('/notifications/read-all/'),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
  })
}
