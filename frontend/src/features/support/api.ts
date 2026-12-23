import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  ComplaintCategory,
  ComplaintDetail,
  ComplaintListItem,
  ComplaintStatus,
  ComplaintSummary,
  FAQ,
  FarmerDashboardData,
  HelpContent,
  PortalContact,
} from './types'

type Params = Record<string, string | number | undefined>

/**
 * Farmer-portal query keys all start with 'portal' so the offline cache can keep exactly these
 * (and nothing from the staff screens) on the device.
 */
export const portalKeys = {
  all: ['portal'] as const,
  dashboard: ['portal', 'dashboard'] as const,
  help: ['portal', 'help'] as const,
  complaints: (page: number) => ['portal', 'complaints', page] as const,
  complaint: (id: number) => ['portal', 'complaint', id] as const,
}

export const complaintKeys = {
  all: ['complaints'] as const,
  list: (params: Params) => ['complaints', 'list', params] as const,
  detail: (id: number) => ['complaints', 'detail', id] as const,
  summary: ['complaints', 'summary'] as const,
  contact: ['complaints', 'contact'] as const,
  faqs: ['complaints', 'faqs'] as const,
}

function form(fields: Record<string, string | number | boolean | null | undefined>, files: File[] = []) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== '') body.append(key, String(value))
  }
  for (const file of files) body.append('files', file, file.name)
  return body
}

// ------------------------------------------------------------------ farmer side
export function useFarmerDashboard() {
  return useQuery({ queryKey: portalKeys.dashboard, queryFn: () => api.get<FarmerDashboardData>('/farmer/me/dashboard/') })
}

export function useHelp() {
  return useQuery({ queryKey: portalKeys.help, queryFn: () => api.get<HelpContent>('/farmer/me/help/'), staleTime: 5 * 60_000 })
}

export function useOwnComplaints(page: number) {
  return useQuery({
    queryKey: portalKeys.complaints(page),
    queryFn: () => api.page<ComplaintListItem>('/farmer/me/complaints/', { page }),
    placeholderData: (p) => p,
  })
}

export function useOwnComplaint(id: number) {
  return useQuery({
    queryKey: portalKeys.complaint(id),
    queryFn: () => api.get<ComplaintDetail>(`/farmer/me/complaints/${id}/`),
    enabled: id > 0,
  })
}

export interface NewComplaint {
  category: ComplaintCategory
  subject: string
  description: string
  delivery?: number | null
  payment?: number | null
  files: File[]
}

function useOwnComplaintWrite<V>(fn: (v: V) => Promise<ComplaintDetail>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (complaint) => {
      qc.setQueryData(portalKeys.complaint(complaint.id), complaint)
      void qc.invalidateQueries({ queryKey: ['portal', 'complaints'] })
      void qc.invalidateQueries({ queryKey: portalKeys.dashboard })
    },
  })
}

export function useRaiseComplaint() {
  return useOwnComplaintWrite(({ files, ...fields }: NewComplaint) => api.post<ComplaintDetail>('/farmer/me/complaints/', form(fields, files)))
}

export function useReplyToComplaint(id: number) {
  return useOwnComplaintWrite(({ body, files }: { body: string; files: File[] }) =>
    api.post<ComplaintDetail>(`/farmer/me/complaints/${id}/reply/`, form({ body }, files)),
  )
}

export function useReopenComplaint(id: number) {
  return useOwnComplaintWrite((reason: string) => api.post<ComplaintDetail>(`/farmer/me/complaints/${id}/reopen/`, { reason }))
}

export function useCloseComplaint(id: number) {
  return useOwnComplaintWrite(() => api.post<ComplaintDetail>(`/farmer/me/complaints/${id}/close/`))
}

export const ownAttachmentUrl = (complaintId: number, attachmentId: number) => `/farmer/me/complaints/${complaintId}/attachments/${attachmentId}/`

// ------------------------------------------------------------------ staff side
export function useComplaints(params: Params) {
  return useQuery({
    queryKey: complaintKeys.list(params),
    queryFn: () => api.page<ComplaintListItem>('/complaints/', params),
    placeholderData: (p) => p,
  })
}

export function useComplaintSummary() {
  return useQuery({ queryKey: complaintKeys.summary, queryFn: () => api.get<ComplaintSummary>('/complaints/summary/') })
}

export function useComplaint(id: number) {
  return useQuery({ queryKey: complaintKeys.detail(id), queryFn: () => api.get<ComplaintDetail>(`/complaints/${id}/`), enabled: id > 0 })
}

export interface StaffUpdate {
  body: string
  internal: boolean
  status?: ComplaintStatus | null
  assign_to?: number | null
  files: File[]
}

export function useUpdateComplaint(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ files, ...fields }: StaffUpdate) => api.post<ComplaintDetail>(`/complaints/${id}/update/`, form(fields, files)),
    onSuccess: (complaint) => {
      qc.setQueryData(complaintKeys.detail(id), complaint)
      void qc.invalidateQueries({ queryKey: ['complaints', 'list'] })
      void qc.invalidateQueries({ queryKey: complaintKeys.summary })
    },
  })
}

export const staffAttachmentUrl = (complaintId: number, attachmentId: number) => `/complaints/${complaintId}/attachments/${attachmentId}/`

export function useContactAdmin() {
  return useQuery({ queryKey: complaintKeys.contact, queryFn: () => api.get<PortalContact>('/portal/contact/') })
}

export function useSaveContact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Omit<PortalContact, 'updated_at'>) => api.put<PortalContact>('/portal/contact/', input),
    onSuccess: (contact) => qc.setQueryData(complaintKeys.contact, contact),
  })
}

export function useFaqsAdmin() {
  return useQuery({ queryKey: complaintKeys.faqs, queryFn: () => api.get<FAQ[]>('/portal/faqs/') })
}

export function useSaveFaq(id?: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Partial<Omit<FAQ, 'id'>>) => (id ? api.patch<FAQ>(`/portal/faqs/${id}/`, input) : api.post<FAQ>('/portal/faqs/', input)),
    onSuccess: () => qc.invalidateQueries({ queryKey: complaintKeys.faqs }),
  })
}
