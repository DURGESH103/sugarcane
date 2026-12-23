import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type {
  CaneRate,
  Calculation,
  DeductionCategory,
  EntryInput,
  EntryKind,
  FinanceEntry,
  FinanceSummary,
  LedgerLine,
  OutstandingRow,
  PaymentDetail,
  PaymentListItem,
  PaymentReceipt,
  RateInput,
  ResultFileReport,
  Statement,
} from './types'

type Params = Record<string, string | number | undefined>

export const financeKeys = {
  all: ['finance'] as const,
  summary: ['finance', 'summary'] as const,
  rates: (p: Params) => ['finance', 'rates', p] as const,
  calculation: (p: Params) => ['finance', 'calculation', p] as const,
  entries: (kind: EntryKind, p: Params) => ['finance', 'entries', kind, p] as const,
  categories: ['finance', 'categories'] as const,
  payments: (p: Params) => ['finance', 'payments', p] as const,
  payment: (id: number) => ['finance', 'payment', id] as const,
  statement: (farmer: number, season?: number) => ['finance', 'statement', farmer, season ?? 0] as const,
  ledger: (p: Params) => ['finance', 'ledger', p] as const,
  outstanding: (p: Params) => ['finance', 'outstanding', p] as const,
  own: ['finance', 'own'] as const,
  ownLedger: (page: number) => ['finance', 'own-ledger', page] as const,
}

const ENDPOINT: Record<EntryKind, string> = { advance: 'advances', deduction: 'deductions', adjustment: 'adjustments' }

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: financeKeys.all })
}

export function useFinanceSummary() {
  return useQuery({ queryKey: financeKeys.summary, queryFn: () => api.get<FinanceSummary>('/finance/summary/') })
}

// ------------------------------------------------------------------ rates
export function useRates(params: Params) {
  return useQuery({ queryKey: financeKeys.rates(params), queryFn: () => api.page<CaneRate>('/finance/rates/', params), placeholderData: (p) => p })
}

export function useSaveRate(id?: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: RateInput) => (id ? api.patch<CaneRate>(`/finance/rates/${id}/`, input) : api.post<CaneRate>('/finance/rates/', input)),
    onSuccess: refresh,
  })
}

export function useRateAction() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, action, text }: { id: number; action: 'submit' | 'approve' | 'reject' | 'withdraw'; text?: string }) =>
      api.post<CaneRate>(
        `/finance/rates/${id}/${action}/`,
        action === 'approve' ? { remarks: text ?? '' } : action === 'submit' ? undefined : { reason: text },
      ),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ calculation
export function useCalculation(params: Params, enabled = true) {
  return useQuery({ queryKey: financeKeys.calculation(params), queryFn: () => api.get<Calculation>('/finance/calculation/', params), enabled })
}

export function usePostCredits() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: { season?: number; farmer?: number; deliveries?: number[] }) =>
      api.post<{ posted: number; revised: number; amount: string }>('/finance/calculation/', input),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ advances, deductions, adjustments
export function useEntries(kind: EntryKind, params: Params) {
  return useQuery({
    queryKey: financeKeys.entries(kind, params),
    queryFn: () => api.page<FinanceEntry>(`/finance/${ENDPOINT[kind]}/`, params),
    placeholderData: (p) => p,
  })
}

export function useCreateEntry(kind: EntryKind) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (input: EntryInput) => api.post<FinanceEntry>(`/finance/${ENDPOINT[kind]}/`, input), onSuccess: refresh })
}

export type EntryAction = 'approve' | 'reject' | 'cancel' | 'reverse'

export function useEntryAction(kind: EntryKind) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ id, action, text }: { id: number; action: EntryAction; text: string }) =>
      api.post<FinanceEntry>(`/finance/${ENDPOINT[kind]}/${id}/${action}/`, action === 'approve' ? { remarks: text } : { reason: text }),
    onSuccess: refresh,
  })
}

export function useDeductionCategories() {
  return useQuery({ queryKey: financeKeys.categories, queryFn: () => api.get<DeductionCategory[]>('/finance/deduction-categories/') })
}

export function useSaveCategory(id?: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: Partial<DeductionCategory>) =>
      id ? api.patch<DeductionCategory>(`/finance/deduction-categories/${id}/`, input) : api.post<DeductionCategory>('/finance/deduction-categories/', input),
    onSuccess: refresh,
  })
}

// ------------------------------------------------------------------ payments
export function usePayments(params: Params) {
  return useQuery({ queryKey: financeKeys.payments(params), queryFn: () => api.page<PaymentListItem>('/finance/payments/', params), placeholderData: (p) => p })
}

export function usePayment(id: number) {
  return useQuery({ queryKey: financeKeys.payment(id), queryFn: () => api.get<PaymentDetail>(`/finance/payments/${id}/`), enabled: id > 0 })
}

export function usePreparePayment() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (input: { farmer: number; amount: string; method: string; remarks: string; season?: number | null; client_request_id: string }) =>
      api.post<PaymentDetail>('/finance/payments/', input),
    onSuccess: refresh,
  })
}

export type PaymentAction = 'approve' | 'cancel' | 'paid' | 'failed' | 'reverse' | 'reconcile'

export function usePaymentAction(id: number) {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ action, body }: { action: PaymentAction; body: object }) => api.post<PaymentDetail>(`/finance/payments/${id}/${action}/`, body),
    onSuccess: refresh,
  })
}

export function printPaymentReceipt(id: number) {
  return api.post<PaymentReceipt>(`/finance/payments/${id}/receipt/`)
}

export function useResultFile() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => {
      const body = new FormData()
      body.append('file', file)
      body.append('commit', String(commit))
      return api.post<ResultFileReport>('/finance/payments/result-file/', body)
    },
    onSuccess: (report) => {
      if (report.committed) void refresh()
    },
  })
}

// ------------------------------------------------------------------ ledger and statements
export function useStatement(farmer: number, season?: number) {
  return useQuery({
    queryKey: financeKeys.statement(farmer, season),
    queryFn: () => api.get<Statement>(`/finance/farmers/${farmer}/statement/`, { season }),
    enabled: farmer > 0,
  })
}

export function useLedger(params: Params & { farmer: number }) {
  return useQuery({
    queryKey: financeKeys.ledger(params),
    queryFn: () => api.page<LedgerLine>('/finance/ledger/', params),
    enabled: params.farmer > 0,
    placeholderData: (p) => p,
  })
}

export function useOutstanding(params: Params) {
  return useQuery({
    queryKey: financeKeys.outstanding(params),
    queryFn: async () => {
      const response = await api.page<OutstandingRow>('/finance/outstanding/', params)
      return response
    },
    placeholderData: (p) => p,
  })
}

// ------------------------------------------------------------------ farmer portal
export function useOwnStatement() {
  return useQuery({ queryKey: financeKeys.own, queryFn: () => api.get<Statement>('/farmer/me/finance/') })
}

export function useOwnLedger(page: number) {
  return useQuery({ queryKey: financeKeys.ownLedger(page), queryFn: () => api.page<LedgerLine>('/farmer/me/ledger/', { page }), placeholderData: (p) => p })
}

export function fetchOwnReceipt(paymentId: number) {
  return api.get<PaymentReceipt>(`/farmer/me/payments/${paymentId}/receipt/`)
}
