import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, http } from '@/lib/api'
import type { District, State, Taluka, Village } from './types'

// Address lists are public (the registration wizard uses them before sign-in) and change rarely.
const STALE = 10 * 60_000
const anonymous = { skipAuth: true, skipRefresh: true } as const

async function getList<T>(url: string, params: Record<string, string | number | boolean | undefined>) {
  const response = await http.get<{ data: T[] }>(url, { params, ...anonymous })
  return response.data.data
}

export const locationKeys = {
  all: ['locations'] as const,
  states: ['locations', 'states'] as const,
  districts: (state: number) => ['locations', 'districts', state] as const,
  talukas: (district: number, includeInactive: boolean) => ['locations', 'talukas', district, includeInactive] as const,
  villages: (taluka: number, includeInactive: boolean) => ['locations', 'villages', taluka, includeInactive] as const,
}

export function useStates() {
  return useQuery({ queryKey: locationKeys.states, queryFn: () => getList<State>('/locations/states/', {}), staleTime: STALE })
}

export function useDistricts(state: number | null) {
  return useQuery({
    queryKey: locationKeys.districts(state ?? 0),
    queryFn: () => getList<District>('/locations/districts/', { state: state! }),
    enabled: !!state,
    staleTime: STALE,
  })
}

export function useTalukas(district: number | null, includeInactive = false) {
  return useQuery({
    queryKey: locationKeys.talukas(district ?? 0, includeInactive),
    queryFn: () => getList<Taluka>('/locations/talukas/', { district: district!, include_inactive: includeInactive || undefined }),
    enabled: !!district,
    staleTime: STALE,
  })
}

export function useVillages(taluka: number | null, includeInactive = false) {
  return useQuery({
    queryKey: locationKeys.villages(taluka ?? 0, includeInactive),
    queryFn: () => getList<Village>('/locations/villages/', { taluka: taluka!, include_inactive: includeInactive || undefined }),
    enabled: !!taluka,
    staleTime: STALE,
  })
}

function useInvalidateLocations() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: locationKeys.all })
}

export function useSaveTaluka() {
  const invalidate = useInvalidateLocations()
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: number; district?: number; name?: string; is_active?: boolean }) =>
      id ? api.patch<Taluka>(`/locations/talukas/${id}/`, body) : api.post<Taluka>('/locations/talukas/', body),
    onSuccess: invalidate,
  })
}

export function useSaveVillage() {
  const invalidate = useInvalidateLocations()
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: number; taluka?: number; name?: string; pincode?: string; is_active?: boolean }) =>
      id ? api.patch<Village>(`/locations/villages/${id}/`, body) : api.post<Village>('/locations/villages/', body),
    onSuccess: invalidate,
  })
}
