import type { Decimal, FarmerRef } from '@/features/land/types'
import type { SeasonSummary } from '@/features/seasons/types'

export type ConnectionType = 'SERIAL' | 'USB_SERIAL' | 'TCP' | 'MANUFACTURER_API' | 'SIMULATOR'
export type ConnectionState = 'ONLINE' | 'OFFLINE' | 'ERROR' | 'NEVER'
export type CalibrationState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NONE'
export type WeightSource = 'DEVICE' | 'MANUAL'
export type WeighmentStatus = 'IN_PROGRESS' | 'COMPLETED' | 'VOIDED'
export type CorrectionStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface ParserSettings {
  pattern: string
  unit: 'KG' | 'QUINTAL' | 'TONNE'
  divisor: number
  stable_value: string
  terminator: string
}

export interface Device {
  id: number
  code: string
  name: string
  location: string
  connection_type: ConnectionType
  connection_type_label: string
  connection_settings: Record<string, string | number>
  parser_settings: ParserSettings
  capacity_kg: Decimal
  min_weight_kg: Decimal
  resolution_kg: Decimal
  stability_count: number
  stability_tolerance_kg: Decimal
  max_reading_age_seconds: number
  is_active: boolean
  has_key: boolean
  api_key_prefix: string
  api_key_issued_at: string | null
  last_seen_at: string | null
  agent_status: string
  agent_message: string
  agent_version: string
  connection: ConnectionState
  calibration: { state: CalibrationState; valid_until: string | null; certificate_number: string }
  created_at: string
  updated_at: string
}

export interface DeviceInput {
  code: string
  name: string
  location: string
  connection_type: ConnectionType
  connection_settings: Record<string, string | number>
  parser_settings: Partial<ParserSettings>
  capacity_kg: string
  min_weight_kg: string
  resolution_kg: string
  stability_count: number
  stability_tolerance_kg: string
  max_reading_age_seconds: number
  is_active: boolean
}

export interface LiveReading {
  connection: ConnectionState
  agent_status: string
  agent_message: string
  last_seen_at: string | null
  reading: {
    reading_id: string
    weight_kg: Decimal
    is_stable: boolean
    is_valid: boolean
    invalid_reason: string
    received_at: string
    device_timestamp: string | null
  } | null
}

export interface Calibration {
  id: number
  calibrated_on: string
  valid_until: string
  certificate_number: string
  agency: string
  remarks: string
  recorded_by_name: string
  created_at: string
}

export interface DeviceLog {
  id: number
  event: string
  event_label: string
  message: string
  details: Record<string, unknown>
  occurred_at: string | null
  created_at: string
}

export interface DeviceRef {
  id: number
  code: string
  name: string
}

export interface ReadingRecord {
  reading_id: string
  weight_kg: Decimal
  device_timestamp: string | null
  received_at: string
  raw_frame: string
}

export interface WeighmentListItem {
  id: number
  slip_number: string
  delivery: {
    id: number
    delivery_number: string
    slip_number: string
    status: string
    status_label: string
    variety_code: string
    arrived_at: string | null
    accepted_weight_kg: Decimal | null
  }
  farmer: FarmerRef
  season: SeasonSummary
  vehicle_number: string
  status: WeighmentStatus
  status_label: string
  gross_kg: Decimal
  gross_at: string
  gross_source: WeightSource
  gross_device: DeviceRef | null
  gross_operator_name: string
  tare_kg: Decimal | null
  tare_at: string | null
  tare_source: WeightSource | ''
  tare_device: DeviceRef | null
  tare_operator_name: string
  effective_gross_kg: Decimal
  effective_tare_kg: Decimal | null
  net_kg: Decimal | null
  confirmed_at: string | null
  is_corrected: boolean
  has_manual: boolean
  created_at: string
}

export interface WeighmentEvent {
  id: number
  event: string
  label: string
  actor_label: string
  remarks: string
  details: Record<string, unknown>
  created_at: string
}

export interface Correction {
  id: number
  weighment_id: number
  weighment_slip: string
  delivery_number: string
  farmer_name: string
  vehicle_number: string
  field: 'GROSS' | 'TARE'
  field_label: string
  current_kg: Decimal
  corrected_kg: Decimal
  reason: string
  status: CorrectionStatus
  status_label: string
  requested_by_id: number
  requested_by_name: string
  requested_at: string
  decided_by_name: string
  decided_at: string | null
  decision_remarks: string
}

export interface WeighmentDetail extends WeighmentListItem {
  gross_notes: string
  tare_notes: string
  gross_reading: ReadingRecord | null
  tare_reading: ReadingRecord | null
  confirmed_by_name: string
  voided_by_name: string
  voided_at: string | null
  void_reason: string
  slip_print_count: number
  events: WeighmentEvent[]
  corrections: Correction[]
}

export interface CaptureInput {
  source: WeightSource
  device: number
  reading?: string | null
  weight_kg?: string | null
  notes?: string
}

export type WeighmentFilters = Partial<
  Record<
    'search' | 'status' | 'season' | 'device' | 'farmer' | 'delivery' | 'operator' | 'source' | 'corrected' | 'date_from' | 'date_to' | 'ordering',
    string | number
  >
> & { page?: number; page_size?: number }

export interface WeighbridgeSummary {
  today: { date: string; completed: number; net_kg: Decimal | number; manual: number }
  waiting_gross: number
  waiting_tare: number
  waiting_confirmation: number
  pending_corrections: number
  devices: { id: number; code: string; name: string; connection: ConnectionState; calibration: CalibrationState; last_seen_at: string | null }[]
  daily: { date: string; weighments: number; net_kg: Decimal | number }[]
}

export type WeighReportGroup = 'day' | 'device' | 'operator' | 'variety'

export interface WeighReportRow {
  key: string | number | null
  label: string
  weighments: number
  net_kg: Decimal | number
  gross_kg: Decimal | number
  tare_kg: Decimal | number
  manual: number
  corrected: number
}

export interface WeighReport {
  group_by: WeighReportGroup
  rows: WeighReportRow[]
  totals: Omit<WeighReportRow, 'key' | 'label'>
}

export interface Slip {
  factory_name: string
  copy_number: number
  printed_at: string
  printed_by: string
  weighment: WeighmentDetail
}
