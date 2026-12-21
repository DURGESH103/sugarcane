import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { AuditEntry, AuditFilters } from './types'

export function useAuditLogs(filters: AuditFilters, enabled = true) {
  return useQuery({
    queryKey: ['audit', 'list', filters],
    queryFn: () => api.page<AuditEntry>('/audit-logs/', { ...filters }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useAuditActions() {
  return useQuery({ queryKey: ['audit', 'actions'], queryFn: () => api.get<{ value: string; label: string }[]>('/audit-logs/actions/'), staleTime: Infinity })
}
