import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'

export interface EventSetting {
  event: string
  label: string
  description: string
  category: string
  sms_enabled: boolean
  email_enabled: boolean
  is_default: boolean
  sms_template_configured: boolean
  updated_at: string | null
  updated_by: string | null
}

export interface ChannelStatus {
  sms_backend: string
  sms_live: boolean
  sms_ready: boolean
  email_backend: string
  email_live: boolean
  queued: number
  failed: number
}

export type DeliveryState = 'QUEUED' | 'SENT' | 'FAILED'

export interface MessageLogItem {
  id: number
  event: string
  event_label: string
  channel: 'SMS' | 'EMAIL'
  destination: string
  user_name: string | null
  subject: string
  body: string
  status: DeliveryState
  status_label: string
  attempts: number
  last_error: string
  provider_reference: string
  created_at: string
  sent_at: string | null
}

type Params = Record<string, string | number | undefined>

export const notificationSettingKeys = {
  all: ['notification-settings'] as const,
  events: ['notification-settings', 'events'] as const,
  channels: ['notification-settings', 'channels'] as const,
  log: (params: Params) => ['notification-settings', 'log', params] as const,
}

export function useEventSettings() {
  return useQuery({ queryKey: notificationSettingKeys.events, queryFn: () => api.get<EventSetting[]>('/notifications/settings/events/') })
}

export function useChannelStatus() {
  return useQuery({ queryKey: notificationSettingKeys.channels, queryFn: () => api.get<ChannelStatus>('/notifications/settings/channels/') })
}

type EventChange = { event: string; sms_enabled?: boolean; email_enabled?: boolean }

/**
 * Switch a channel. The list is updated in the same click (a controlled checkbox would otherwise
 * flip back until the server answers) and restored if the server refuses.
 */
export function useSaveEventSetting() {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: (body: EventChange) => api.put<EventSetting>('/notifications/settings/events/', body),
    onSuccess: (saved) => {
      qc.setQueryData<EventSetting[]>(notificationSettingKeys.events, (rows) => rows?.map((r) => (r.event === saved.event ? saved : r)))
    },
  })
  const change = (body: EventChange, onError: (error: unknown) => void) => {
    const before = qc.getQueryData<EventSetting[]>(notificationSettingKeys.events)
    qc.setQueryData<EventSetting[]>(notificationSettingKeys.events, (rows) => rows?.map((r) => (r.event === body.event ? { ...r, ...body } : r)))
    mutation.mutate(body, {
      onError: (error) => {
        if (before) qc.setQueryData(notificationSettingKeys.events, before)
        onError(error)
      },
    })
  }
  return { change, isPending: mutation.isPending }
}

export function useMessageLog(params: Params) {
  return useQuery({
    queryKey: notificationSettingKeys.log(params),
    queryFn: () => api.page<MessageLogItem>('/notifications/deliveries/', params),
    placeholderData: keepPreviousData,
  })
}

export function useRetryMessage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<MessageLogItem>(`/notifications/deliveries/${id}/retry/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationSettingKeys.all }),
  })
}
