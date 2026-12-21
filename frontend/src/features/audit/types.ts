export interface AuditEntry {
  id: number
  action: string
  action_label: string
  actor: number | null
  actor_label: string
  entity_type: string
  entity_id: string
  entity_label: string
  changes: Record<string, unknown>
  ip_address: string | null
  user_agent: string
  request_id: string
  created_at: string
}

export interface AuditFilters {
  page: number
  page_size: number
  search?: string
  action?: string
  date_from?: string
  date_to?: string
}
