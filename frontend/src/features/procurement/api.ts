import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  DeliveryCreateInput,
  DeliveryDetail,
  DeliveryFilters,
  DeliveryListItem,
  DeliveryReport,
  DeliverySummary,
  DeliveryUpdateInput,
  OwnDelivery,
  OwnDeliveryDetail,
  Receipt,
  ReportGroup,
  Transporter,
  TransporterInput,
  Vehicle,
  VehicleInput,
} from './types'

export const deliveryKeys = {
  all: ['deliveries'] as const,
  list: (filters: DeliveryFilters) => ['deliveries', 'list', filters] as const,
  detail: (id: number) => ['deliveries', 'detail', id] as const,
  summary: (season?: number) => ['deliveries', 'summary', season ?? 0] as const,
  report: (group: ReportGroup, filters: DeliveryFilters) => ['deliveries', 'report', group, filters] as const,
  vehicles: (params: Record<string, string | number | undefined>) => ['deliveries', 'vehicles', params] as const,
  transporters: (params: Record<string, string | number | undefined>) => ['deliveries', 'transporters', params] as const,
  own: (params: Record<string, string | number | undefined>) => ['deliveries', 'own', params] as const,
  ownDetail: (id: number) => ['deliveries', 'own-detail', id] as const,
}

// ------------------------------------------------------------------ fleet
export function useVehicles(
  params: { search?: string; state?: string; vehicle_type?: string; transporter?: string | number; busy?: string; page?: number; page_size?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: deliveryKeys.vehicles(params),
    queryFn: () => api.page<Vehicle>('/vehicles/', params),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useTransporters(params: { search?: string; state?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: deliveryKeys.transporters(params),
    queryFn: () => api.page<Transporter>('/transporters/', params),
    placeholderData: (prev) => prev,
  })
}

function useRefreshDeliveries() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: deliveryKeys.all })
}

export function useSaveVehicle(id?: number) {
  const refresh = useRefreshDeliveries()
  return useMutation({
    mutationFn: (input: Partial<VehicleInput>) => (id ? api.patch<Vehicle>(`/vehicles/${id}/`, input) : api.post<Vehicle>('/vehicles/', input)),
    onSuccess: refresh,
  })
}

export function useSaveTransporter(id?: number) {
  const refresh = useRefreshDeliveries()
  return useMutation({
    mutationFn: (input: Partial<TransporterInput>) =>
      id ? api.patch<Transporter>(`/transporters/${id}/`, input) : api.post<Transporter>('/transporters/', input),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ deliveries
export function useDeliveries(filters: DeliveryFilters, enabled = true) {
  return useQuery({
    queryKey: deliveryKeys.list(filters),
    queryFn: () => api.page<DeliveryListItem>('/deliveries/', { ...filters }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useDelivery(id: number) {
  return useQuery({ queryKey: deliveryKeys.detail(id), queryFn: () => api.get<DeliveryDetail>(`/deliveries/${id}/`), enabled: id > 0 })
}

export function useDeliverySummary(season?: number) {
  return useQuery({
    queryKey: deliveryKeys.summary(season),
    queryFn: () => api.get<DeliverySummary>('/deliveries/summary/', { season }),
    refetchInterval: 60_000, // the gate is busy; keep the dashboard current
  })
}

export function useDeliveryReport(group: ReportGroup, filters: DeliveryFilters) {
  return useQuery({
    queryKey: deliveryKeys.report(group, filters),
    queryFn: () => api.get<DeliveryReport>('/deliveries/report/', { ...filters, group_by: group }),
    placeholderData: (prev) => prev,
  })
}

/** Deliveries change crops (harvest starts on arrival), so refresh land data as well. */
function useRefreshAfterDelivery() {
  const qc = useQueryClient()
  return (delivery?: DeliveryDetail) => {
    if (delivery) qc.setQueryData(deliveryKeys.detail(delivery.id), delivery)
    return Promise.all([qc.invalidateQueries({ queryKey: deliveryKeys.all }), qc.invalidateQueries({ queryKey: ['land'] })])
  }
}

export function useCreateDelivery() {
  const refresh = useRefreshAfterDelivery()
  return useMutation({ mutationFn: (input: DeliveryCreateInput) => api.post<DeliveryDetail>('/deliveries/', input), onSuccess: refresh })
}

export function useUpdateDelivery(id: number) {
  const refresh = useRefreshAfterDelivery()
  return useMutation({ mutationFn: (input: DeliveryUpdateInput) => api.patch<DeliveryDetail>(`/deliveries/${id}/`, input), onSuccess: refresh })
}

export type DeliveryAction = 'arrive' | 'reject' | 'cancel' | 'assign-vehicle'

export function useDeliveryAction(id: number) {
  const refresh = useRefreshAfterDelivery()
  return useMutation({
    mutationFn: ({ action, body }: { action: DeliveryAction; body: Record<string, unknown> }) => api.post<DeliveryDetail>(`/deliveries/${id}/${action}/`, body),
    onSuccess: refresh,
  })
}

/** Records the print (reprints are marked as duplicate copies) and returns the receipt data. */
export function printReceipt(id: number) {
  return api.post<Receipt>(`/deliveries/${id}/receipt/`)
}

// ------------------------------------------------------------------ farmer portal
export function useOwnDeliveries(params: { page: number; season?: string }) {
  return useQuery({
    queryKey: deliveryKeys.own(params),
    queryFn: () => api.page<OwnDelivery>('/farmer/me/deliveries/', params),
    placeholderData: (prev) => prev,
  })
}

export function useOwnDelivery(id: number) {
  return useQuery({
    queryKey: deliveryKeys.ownDetail(id),
    queryFn: () => api.get<OwnDeliveryDetail>(`/farmer/me/deliveries/${id}/`),
    enabled: id > 0,
  })
}
