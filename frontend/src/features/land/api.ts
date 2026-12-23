import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  AreaUnit,
  CaneVariety,
  Crop,
  CropFilters,
  CropHistoryEntry,
  CropInput,
  LandDetail,
  LandFilters,
  LandInput,
  LandRecord,
  LandSummary,
  OwnLand,
} from './types'

export const landKeys = {
  all: ['land'] as const,
  list: (filters: LandFilters) => ['land', 'list', filters] as const,
  detail: (id: number) => ['land', 'detail', id] as const,
  summary: (season?: number) => ['land', 'summary', season ?? 0] as const,
  crops: (filters: CropFilters) => ['land', 'crops', filters] as const,
  crop: (id: number) => ['land', 'crop', id] as const,
  cropHistory: (id: number) => ['land', 'crop-history', id] as const,
  varieties: (includeInactive: boolean) => ['land', 'varieties', includeInactive] as const,
  units: (includeInactive: boolean) => ['land', 'units', includeInactive] as const,
  own: ['land', 'own'] as const,
}

// ------------------------------------------------------------------ masters
export function useVarieties(includeInactive = false) {
  return useQuery({
    queryKey: landKeys.varieties(includeInactive),
    queryFn: () => api.get<CaneVariety[]>('/cane-varieties/', { include_inactive: includeInactive || undefined }),
    staleTime: 5 * 60_000,
  })
}

export function useAreaUnits(includeInactive = false) {
  return useQuery({
    queryKey: landKeys.units(includeInactive),
    queryFn: () => api.get<AreaUnit[]>('/area-units/', { include_inactive: includeInactive || undefined }),
    staleTime: 5 * 60_000,
  })
}

function useRefreshLand() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: landKeys.all })
}

export function useSaveVariety(id?: number) {
  const refresh = useRefreshLand()
  return useMutation({
    mutationFn: (input: Partial<Pick<CaneVariety, 'code' | 'name' | 'description' | 'is_active'>>) =>
      id ? api.patch<CaneVariety>(`/cane-varieties/${id}/`, input) : api.post<CaneVariety>('/cane-varieties/', input),
    onSuccess: refresh,
  })
}

export function useSaveAreaUnit(id?: number) {
  const refresh = useRefreshLand()
  return useMutation({
    mutationFn: (input: { code?: string; name?: string; hectares_per_unit?: string | null; is_active?: boolean }) =>
      id ? api.patch<AreaUnit>(`/area-units/${id}/`, input) : api.post<AreaUnit>('/area-units/', input),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ land
export function useLandRecords(filters: LandFilters, enabled = true) {
  return useQuery({
    queryKey: landKeys.list(filters),
    queryFn: () => api.page<LandRecord>('/land/', { ...filters }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useLandRecord(id: number) {
  return useQuery({ queryKey: landKeys.detail(id), queryFn: () => api.get<LandDetail>(`/land/${id}/`), enabled: id > 0 })
}

export function useLandSummary(season?: number) {
  return useQuery({ queryKey: landKeys.summary(season), queryFn: () => api.get<LandSummary>('/land/summary/', { season }) })
}

export function useSaveLand(id?: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: LandInput) => (id ? api.patch<LandDetail>(`/land/${id}/`, input) : api.post<LandDetail>('/land/', input)),
    onSuccess: (land) => {
      qc.setQueryData(landKeys.detail(land.id), land)
      return qc.invalidateQueries({ queryKey: landKeys.all })
    },
  })
}

export function useLandAction(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ action, reason }: { action: 'archive' | 'restore'; reason?: string }) =>
      api.post<LandDetail>(`/land/${id}/${action}/`, action === 'archive' ? { reason } : undefined),
    onSuccess: (land) => {
      qc.setQueryData(landKeys.detail(land.id), land)
      return qc.invalidateQueries({ queryKey: landKeys.all })
    },
  })
}

// ------------------------------------------------------------------ crops
export function useCrops(filters: CropFilters, enabled = true) {
  return useQuery({
    queryKey: landKeys.crops(filters),
    queryFn: () => api.page<Crop>('/crops/', { ...filters }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useCrop(id: number) {
  return useQuery({ queryKey: landKeys.crop(id), queryFn: () => api.get<Crop>(`/crops/${id}/`), enabled: id > 0 })
}

export function useCropHistory(id: number) {
  return useQuery({ queryKey: landKeys.cropHistory(id), queryFn: () => api.get<CropHistoryEntry[]>(`/crops/${id}/history/`) })
}

export function useSaveCrop(id?: number) {
  const refresh = useRefreshLand()
  return useMutation({
    mutationFn: (input: CropInput) => (id ? api.patch<Crop>(`/crops/${id}/`, input) : api.post<Crop>('/crops/', input)),
    onSuccess: refresh,
  })
}

export type CropAction = 'start-harvest' | 'complete-harvest' | 'cancel' | 'reopen'

export function useCropAction(id: number) {
  const refresh = useRefreshLand()
  return useMutation({
    mutationFn: ({ action, text, date }: { action: CropAction; text: string; date?: string }) => {
      const body = action === 'cancel' || action === 'reopen' ? { reason: text } : { remarks: text, date: date || null }
      return api.post<Crop>(`/crops/${id}/${action}/`, body)
    },
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ farmer portal
export function useOwnLand() {
  return useQuery({ queryKey: landKeys.own, queryFn: () => api.get<OwnLand[]>('/farmer/me/land/') })
}
