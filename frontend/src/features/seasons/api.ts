import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Season, SeasonInput } from './types'

export const seasonKeys = { all: ['seasons'] as const }

export function useSeasons(enabled = true) {
  return useQuery({ queryKey: seasonKeys.all, queryFn: () => api.get<Season[]>('/seasons/'), enabled, staleTime: 60_000 })
}

/** The active season (there is at most one), or null when none is open. */
export function useActiveSeason() {
  const query = useSeasons()
  return { ...query, season: query.data?.find((s) => s.status === 'ACTIVE') ?? null }
}

function useRefresh() {
  const qc = useQueryClient()
  // Season changes affect what land and delivery screens allow, so refresh those too.
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: seasonKeys.all }),
      qc.invalidateQueries({ queryKey: ['land'] }),
      qc.invalidateQueries({ queryKey: ['deliveries'] }),
    ])
}

export function useSaveSeason(id?: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: SeasonInput) => (id ? api.patch<Season>(`/seasons/${id}/`, input) : api.post<Season>('/seasons/', input)),
    onSuccess: refresh,
  })
}

export type SeasonAction = 'open' | 'close' | 'reopen'

export function useSeasonAction() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, action, text }: { id: number; action: SeasonAction; text: string }) =>
      api.post<Season>(`/seasons/${id}/${action}/`, action === 'reopen' ? { reason: text } : { remarks: text }),
    onSuccess: refresh,
  })
}
