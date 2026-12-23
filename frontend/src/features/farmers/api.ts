import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, http } from '@/lib/api'
import type {
  BankInput,
  DocumentStatus,
  DocumentType,
  DuplicateReport,
  FarmerDetail,
  FarmerDocument,
  FarmerFilters,
  FarmerInput,
  FarmerListItem,
  FarmerStats,
  ImportReport,
  OwnFarmerProfile,
  QueuedDocument,
  StaffFarmerCreateInput,
  StatusHistoryEntry,
} from './types'

export const farmerKeys = {
  all: ['farmers'] as const,
  list: (filters: FarmerFilters) => ['farmers', 'list', filters] as const,
  stats: ['farmers', 'stats'] as const,
  detail: (id: number) => ['farmers', 'detail', id] as const,
  history: (id: number) => ['farmers', 'history', id] as const,
  duplicates: (id: number) => ['farmers', 'duplicates', id] as const,
  queue: (params: Record<string, string | number>) => ['farmers', 'queue', params] as const,
  own: ['farmers', 'own'] as const,
}

export function useFarmers(filters: FarmerFilters, enabled = true) {
  return useQuery({
    queryKey: farmerKeys.list(filters),
    queryFn: () => api.page<FarmerListItem>('/farmers/', { ...filters }),
    placeholderData: (prev) => prev,
    enabled,
  })
}

export function useFarmerStats(enabled = true) {
  return useQuery({ queryKey: farmerKeys.stats, queryFn: () => api.get<FarmerStats>('/farmers/stats/'), enabled })
}

export function useFarmer(id: number) {
  return useQuery({ queryKey: farmerKeys.detail(id), queryFn: () => api.get<FarmerDetail>(`/farmers/${id}/`), enabled: id > 0 })
}

export function useFarmerHistory(id: number) {
  return useQuery({ queryKey: farmerKeys.history(id), queryFn: () => api.get<StatusHistoryEntry[]>(`/farmers/${id}/history/`) })
}

export function useFarmerDuplicates(id: number, enabled: boolean) {
  return useQuery({ queryKey: farmerKeys.duplicates(id), queryFn: () => api.get<DuplicateReport>(`/farmers/${id}/duplicates/`), enabled })
}

export function useDocumentQueue(params: { page: number; page_size: number; status: DocumentStatus; doc_type?: DocumentType | '' }) {
  return useQuery({
    queryKey: farmerKeys.queue(params),
    queryFn: () => api.page<QueuedDocument>('/farmer-documents/', params),
    placeholderData: (prev) => prev,
  })
}

/** Any change to a farmer can move counts, lists and queues, so refresh the whole module. */
function useRefreshFarmers() {
  const qc = useQueryClient()
  return (farmer?: FarmerDetail) => {
    if (farmer) qc.setQueryData(farmerKeys.detail(farmer.id), farmer)
    return qc.invalidateQueries({ queryKey: farmerKeys.all })
  }
}

export function useCreateFarmer() {
  const refresh = useRefreshFarmers()
  return useMutation({ mutationFn: (input: StaffFarmerCreateInput) => api.post<FarmerDetail>('/farmers/', input), onSuccess: refresh })
}

export function useUpdateFarmer(id: number) {
  const refresh = useRefreshFarmers()
  return useMutation({
    mutationFn: (input: Partial<FarmerInput & { mobile: string }>) => api.patch<FarmerDetail>(`/farmers/${id}/`, input),
    onSuccess: refresh,
  })
}

export function useUpdateBankAccount(id: number) {
  const refresh = useRefreshFarmers()
  return useMutation({ mutationFn: (input: BankInput) => api.put<FarmerDetail>(`/farmers/${id}/bank-account/`, input), onSuccess: refresh })
}

export function useVerifyBankAccount(id: number) {
  const refresh = useRefreshFarmers()
  return useMutation({ mutationFn: () => api.post<FarmerDetail>(`/farmers/${id}/bank-account/verify/`), onSuccess: refresh })
}

export function revealAccountNumber(id: number) {
  return api.post<{ account_number: string }>(`/farmers/${id}/bank-account/reveal/`)
}

export function useClearDuplicates(id: number) {
  const refresh = useRefreshFarmers()
  return useMutation({ mutationFn: (remark: string) => api.post<FarmerDetail>(`/farmers/${id}/duplicates/clear/`, { remark }), onSuccess: refresh })
}

export type Decision = 'verify' | 'approve' | 'reject' | 'suspend' | 'reactivate'

export function useDecision(id: number) {
  const refresh = useRefreshFarmers()
  return useMutation({
    mutationFn: ({ decision, text }: { decision: Decision; text: string }) => {
      const field = decision === 'reject' || decision === 'suspend' ? 'reason' : 'remarks'
      return api.post<FarmerDetail>(`/farmers/${id}/${decision}/`, { [field]: text })
    },
    onSuccess: refresh,
  })
}

export function useUploadDocument(farmerId: number) {
  const refresh = useRefreshFarmers()
  return useMutation({
    mutationFn: ({ docType, file }: { docType: DocumentType; file: Blob & { name?: string } }) => {
      const body = new FormData()
      body.append('doc_type', docType)
      body.append('file', file, file.name ?? 'document')
      return api.post<FarmerDocument>(`/farmers/${farmerId}/documents/`, body)
    },
    onSuccess: () => refresh(),
  })
}

export function useReviewDocument() {
  const refresh = useRefreshFarmers()
  return useMutation({
    mutationFn: ({ farmerId, docId, status, remarks }: { farmerId: number; docId: number; status: 'VERIFIED' | 'REJECTED'; remarks: string }) =>
      api.post<FarmerDocument>(`/farmers/${farmerId}/documents/${docId}/review/`, { status, remarks }),
    onSuccess: () => refresh(),
  })
}

/** Fetches a private document with the access token (a plain link would not carry it). */
export async function fetchDocumentBlob(url: string): Promise<Blob> {
  const response = await http.get<Blob>(url, { responseType: 'blob' })
  return response.data
}

export const documentFileUrl = (farmerId: number, docId: number) => `/farmers/${farmerId}/documents/${docId}/file/`
export const ownDocumentFileUrl = (docId: number) => `/farmer/me/documents/${docId}/file/`

function filenameFrom(disposition: string | undefined, fallback: string) {
  const match = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)
  return match ? decodeURIComponent(match[1]!) : fallback
}

/** Downloads a server-generated file (export, template) and hands it to the browser. */
export async function downloadFile(url: string, params: Record<string, string | number | undefined>, fallbackName: string) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
  const response = await http.get<Blob>(url, { params: clean, responseType: 'blob', timeout: 120_000 })
  const name = filenameFrom(response.headers['content-disposition'] as string | undefined, fallbackName)
  saveBlob(response.data, name)
}

export function saveBlob(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

export function useImportFarmers() {
  const refresh = useRefreshFarmers()
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => {
      const body = new FormData()
      body.append('file', file)
      body.append('commit', String(commit))
      return api.post<ImportReport>('/farmers/import/', body, { timeout: 120_000 })
    },
    onSuccess: (report) => {
      if (report.committed) void refresh()
    },
  })
}

// ------------------------------------------------------------------ farmer portal
export function useOwnFarmerProfile(enabled = true) {
  return useQuery({
    queryKey: farmerKeys.own,
    queryFn: () => api.get<OwnFarmerProfile>('/farmer/me/'),
    enabled,
    retry: (count, error) => (error as { status?: number }).status !== 404 && count < 2,
  })
}

export function useUpdateOwnProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { email?: string; address_line?: string; pincode?: string }) => api.patch<OwnFarmerProfile>('/farmer/me/', input),
    onSuccess: (profile) => qc.setQueryData(farmerKeys.own, profile),
  })
}

export function useUploadOwnDocument() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ docType, file }: { docType: DocumentType; file: Blob & { name?: string } }) => {
      const body = new FormData()
      body.append('doc_type', docType)
      body.append('file', file, file.name ?? 'document')
      return api.post<FarmerDocument>('/farmer/me/documents/', body)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: farmerKeys.own }),
  })
}
