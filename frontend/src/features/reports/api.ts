import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, http, type Pagination } from '@/lib/api'
import type { FactoryProfile, Overview, ReportData, ReportInfo } from './types'

type Params = Record<string, string | number | undefined>

export const reportKeys = {
  all: ['reports'] as const,
  catalog: ['reports', 'catalog'] as const,
  run: (key: string, params: Params) => ['reports', 'run', key, params] as const,
  overview: ['reports', 'overview'] as const,
  factory: ['reports', 'factory'] as const,
}

export function useOverview(enabled = true) {
  return useQuery({
    queryKey: reportKeys.overview,
    queryFn: () => api.get<Overview>('/analytics/overview/'),
    enabled,
    refetchInterval: 120_000, // the gate and weighbridge keep working; keep the figures current
  })
}

export function useReportCatalog() {
  return useQuery({ queryKey: reportKeys.catalog, queryFn: () => api.get<ReportInfo[]>('/reports/'), staleTime: 5 * 60_000 })
}

export async function fetchReport(key: string, params: Params): Promise<{ data: ReportData; pagination: Pagination }> {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
  const response = await http.get<{ data: ReportData; meta: { pagination: Pagination } }>(`/reports/${key}/`, { params: clean })
  return { data: response.data.data, pagination: response.data.meta.pagination }
}

export function useReport(key: string, params: Params, enabled = true) {
  return useQuery({
    queryKey: reportKeys.run(key, params),
    queryFn: () => fetchReport(key, params),
    enabled,
    placeholderData: keepPreviousData,
  })
}

export function useFactoryProfile() {
  return useQuery({ queryKey: reportKeys.factory, queryFn: () => api.get<FactoryProfile>('/settings/factory/'), staleTime: 10 * 60_000 })
}

export interface FactoryProfileInput {
  name: string
  address: string
  phone: string
  email: string
  gstin: string
  logo?: File | null
  remove_logo?: boolean
}

export function useSaveFactoryProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ logo, remove_logo, ...fields }: FactoryProfileInput) => {
      const body = new FormData()
      for (const [key, value] of Object.entries(fields)) body.append(key, value)
      if (logo) body.append('logo', logo)
      if (remove_logo) body.append('remove_logo', 'true')
      return api.put<FactoryProfile>('/settings/factory/', body)
    },
    onSuccess: (data) => qc.setQueryData(reportKeys.factory, data),
  })
}

/** The logo is served only to signed-in staff, so it is fetched with the session and shown as a blob URL. */
export async function fetchLogo(): Promise<string | null> {
  try {
    const response = await http.get<Blob>('/settings/factory/logo/', { responseType: 'blob' })
    return URL.createObjectURL(response.data)
  } catch {
    return null
  }
}
