import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  Calibration,
  CaptureInput,
  Correction,
  CorrectionStatus,
  Device,
  DeviceInput,
  DeviceLog,
  LiveReading,
  Slip,
  WeighbridgeSummary,
  WeighmentDetail,
  WeighmentFilters,
  WeighmentListItem,
  WeighReport,
  WeighReportGroup,
} from './types'

export const wbKeys = {
  all: ['weighbridge'] as const,
  devices: ['weighbridge', 'devices'] as const,
  device: (id: number) => ['weighbridge', 'device', id] as const,
  live: (id: number) => ['weighbridge', 'live', id] as const,
  calibrations: (id: number) => ['weighbridge', 'calibrations', id] as const,
  logs: (id: number) => ['weighbridge', 'logs', id] as const,
  list: (filters: WeighmentFilters) => ['weighbridge', 'weighments', filters] as const,
  detail: (id: number) => ['weighbridge', 'weighment', id] as const,
  summary: ['weighbridge', 'summary'] as const,
  corrections: (status: string) => ['weighbridge', 'corrections', status] as const,
  report: (group: WeighReportGroup, filters: WeighmentFilters) => ['weighbridge', 'report', group, filters] as const,
}

// ------------------------------------------------------------------ devices
export function useDevices(options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: wbKeys.devices,
    queryFn: () => api.get<Device[]>('/weighbridge/devices/'),
    refetchInterval: options.poll ? 5000 : false,
  })
}

export function useDevice(id: number) {
  return useQuery({ queryKey: wbKeys.device(id), queryFn: () => api.get<Device>(`/weighbridge/devices/${id}/`), enabled: id > 0, refetchInterval: 5000 })
}

/** The weighbridge's current weight, refreshed every second while the desk is open. */
export function useLiveReading(deviceId: number | null) {
  return useQuery({
    queryKey: wbKeys.live(deviceId ?? 0),
    queryFn: () => api.get<LiveReading>(`/weighbridge/devices/${deviceId}/live/`),
    enabled: !!deviceId,
    refetchInterval: 1000,
    refetchIntervalInBackground: false,
    retry: false,
  })
}

export function useCalibrations(id: number) {
  return useQuery({ queryKey: wbKeys.calibrations(id), queryFn: () => api.get<Calibration[]>(`/weighbridge/devices/${id}/calibrations/`) })
}

export function useDeviceLogs(id: number) {
  return useQuery({ queryKey: wbKeys.logs(id), queryFn: () => api.get<DeviceLog[]>(`/weighbridge/devices/${id}/logs/`), refetchInterval: 10_000 })
}

function useRefresh() {
  const qc = useQueryClient()
  // Weighments change deliveries and crops too.
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: wbKeys.all }),
      qc.invalidateQueries({ queryKey: ['deliveries'] }),
      qc.invalidateQueries({ queryKey: ['land'] }),
    ])
}

export function useSaveDevice(id?: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: Partial<DeviceInput>) =>
      id ? api.patch<Device>(`/weighbridge/devices/${id}/`, input) : api.post<Device>('/weighbridge/devices/', input),
    onSuccess: refresh,
  })
}

export function useIssueKey(id: number) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: () => api.post<{ key: string; prefix: string }>(`/weighbridge/devices/${id}/issue-key/`), onSuccess: refresh })
}

export function useRecordCalibration(id: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: Omit<Calibration, 'id' | 'recorded_by_name' | 'created_at'>) =>
      api.post<Calibration>(`/weighbridge/devices/${id}/calibrations/`, input),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ weighments
export function useWeighments(filters: WeighmentFilters, options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: wbKeys.list(filters),
    queryFn: () => api.page<WeighmentListItem>('/weighments/', { ...filters }),
    placeholderData: (prev) => prev,
    refetchInterval: options.poll ? 5000 : false,
  })
}

export function useWeighment(id: number) {
  return useQuery({ queryKey: wbKeys.detail(id), queryFn: () => api.get<WeighmentDetail>(`/weighments/${id}/`), enabled: id > 0 })
}

export function useWeighbridgeSummary() {
  return useQuery({ queryKey: wbKeys.summary, queryFn: () => api.get<WeighbridgeSummary>('/weighments/summary/'), refetchInterval: 15_000 })
}

export function useWeighReport(group: WeighReportGroup, filters: WeighmentFilters) {
  return useQuery({
    queryKey: wbKeys.report(group, filters),
    queryFn: () => api.get<WeighReport>('/weighments/report/', { ...filters, group_by: group }),
    placeholderData: (prev) => prev,
  })
}

export function useCaptureGross() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (input: CaptureInput & { delivery: number }) => api.post<WeighmentDetail>('/weighments/', input), onSuccess: refresh })
}

export type WeighmentAction = 'tare' | 'confirm' | 'void'

export function useWeighmentAction(id: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ action, body }: { action: WeighmentAction; body: object }) => api.post<WeighmentDetail>(`/weighments/${id}/${action}/`, body),
    onSuccess: refresh,
  })
}

export function printSlip(id: number) {
  return api.post<Slip>(`/weighments/${id}/slip/`)
}

// ------------------------------------------------------------------ corrections
export function useRequestCorrection(id: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: { field: 'GROSS' | 'TARE'; corrected_kg: string; reason: string }) => api.post<Correction>(`/weighments/${id}/corrections/`, input),
    onSuccess: refresh,
  })
}

export function useCorrections(status: CorrectionStatus | '') {
  return useQuery({
    queryKey: wbKeys.corrections(status),
    queryFn: () => api.page<Correction>('/weighment-corrections/', { status: status || undefined, page_size: 50 }),
  })
}

export function useDecideCorrection() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, decision, remarks }: { id: number; decision: 'approve' | 'reject'; remarks: string }) =>
      api.post<Correction>(`/weighment-corrections/${id}/${decision}/`, { remarks }),
    onSuccess: refresh,
  })
}
