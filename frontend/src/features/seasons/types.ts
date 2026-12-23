export type SeasonStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED'

export interface Season {
  id: number
  name: string
  code: string
  start_date: string
  end_date: string
  status: SeasonStatus
  status_label: string
  opened_at: string | null
  closed_at: string | null
  remarks: string
  created_at: string
  updated_at: string
}

/** Compact reference embedded in crops and deliveries. */
export interface SeasonSummary {
  id: number
  name: string
  code: string
  status: SeasonStatus
  status_label: string
}

export interface SeasonInput {
  name: string
  code: string
  start_date: string
  end_date: string
  remarks: string
}
