export type ColumnKind = 'text' | 'date' | 'int' | 'qtl' | 'money' | 'status'

export type FilterKey =
  | 'date_from'
  | 'date_to'
  | 'farmer'
  | 'village'
  | 'taluka'
  | 'district'
  | 'season'
  | 'variety'
  | 'delivery_status'
  | 'payment_status'
  | 'farmer_status'
  | 'entry_status'

export interface ReportInfo {
  key: string
  title: string
  group: string
  description: string
  date_basis: string
  filters: { key: FilterKey; label: string; required: boolean; choices: { value: string; label: string }[] | null }[]
  can_export: boolean
}

export interface ReportColumn {
  key: string
  label: string
  kind: ColumnKind
  total: boolean
}

export type Cell = string | number | null

export interface SummaryItem {
  label: string
  value: Cell
  kind: 'int' | 'qtl' | 'money' | 'date'
}

export interface ReportData {
  report: ReportInfo
  columns: ReportColumn[]
  rows: Record<string, Cell>[]
  totals: Record<string, Cell> | null
  summary: SummaryItem[]
  applied: { key: FilterKey; label: string; value: string }[]
  generated_at: string
}

export interface CaneTotals {
  deliveries: number
  quintals: string
}

export interface Overview {
  today: string
  financial_year: string
  season: { id: number; name: string } | null
  farmers?: {
    total: number
    active: number
    pending: number
    verified: number
    suspended: number
    registered_this_month: number
  }
  cane?: {
    today: CaneTotals
    this_month: CaneTotals
    financial_year: CaneTotals
    season: CaneTotals | null
    at_gate: number
    daily: { date: string; deliveries: number; quintals: string }[]
    monthly: { month: string; label: string; deliveries: number; quintals: string }[]
    villages: {
      scope: 'season' | 'financial_year'
      rows: { village: string; farmers: number; deliveries: number; quintals: string }[]
      other_villages: number
      other_quintals: string
    }
  }
  weighbridge?: {
    completed_today: number
    net_today_quintals: string
    manual_today: number
    in_progress: number
    corrections_pending: number
    devices_active: number
    devices_connected: number
  }
  finance?: {
    payable: { farmers: number; amount: string }
    in_payment: string
    paid_total: string
    paid_this_month: string
    paid_this_season: string | null
    open_payments: { count: number; amount: string; waiting_approval: number; waiting_bank: number }
    failed: number
  }
}

export interface FactoryProfile {
  name: string
  display_name: string
  address: string
  phone: string
  email: string
  gstin: string
  has_logo: boolean
  updated_at: string | null
  updated_by_name: string | null
}
