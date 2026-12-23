import type { Decimal, FarmerRef, VarietyRef } from '@/features/land/types'
import type { SeasonSummary } from '@/features/seasons/types'

export type VehicleType = 'TRUCK' | 'TRACTOR_TROLLEY' | 'BULLOCK_CART' | 'OTHER'
export type DeliveryStatus = 'REGISTERED' | 'ARRIVED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED'
export type WeighmentStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'NOT_REQUIRED'

export interface TransporterRef {
  id: number
  name: string
  mobile: string
}

export interface Transporter extends TransporterRef {
  address: string
  remarks: string
  is_active: boolean
  vehicle_count: number
  created_at: string
  updated_at: string
}

export interface TransporterInput {
  name: string
  mobile: string
  address: string
  remarks: string
  is_active: boolean
}

export interface Vehicle {
  id: number
  registration_number: string
  vehicle_type: VehicleType
  vehicle_type_label: string
  transporter: TransporterRef | null
  owner_name: string
  remarks: string
  is_active: boolean
  open_delivery_number: string | null
  created_at: string
  updated_at: string
}

export interface VehicleInput {
  registration_number: string
  vehicle_type: VehicleType
  transporter: number | null
  owner_name: string
  remarks: string
  is_active: boolean
}

export interface DeliveryEvent {
  id: number
  event: string
  event_label: string
  from_status: DeliveryStatus | ''
  to_status: DeliveryStatus | ''
  actor_label: string
  remarks: string
  details: Record<string, unknown>
  created_at: string
}

export interface DeliveryListItem {
  id: number
  delivery_number: string
  season: SeasonSummary
  farmer: FarmerRef
  variety: VarietyRef
  vehicle: { id: number; registration_number: string; vehicle_type: VehicleType; vehicle_type_label: string } | null
  transporter: TransporterRef | null
  slip_number: string
  delivery_date: string
  arrived_at: string | null
  status: DeliveryStatus
  status_label: string
  weighment_status: WeighmentStatus
  weighment_status_label: string
  accepted_weight_kg: Decimal | null
  created_at: string
}

export interface DeliveryDetail extends DeliveryListItem {
  crop: { id: number; registration_number: string; survey_number: string; village_name: string; status: string } | null
  driver_name: string
  driver_mobile: string
  status_reason: string
  remarks: string
  accepted_at: string | null
  receipt_print_count: number
  created_by_name: string
  arrival_recorded_by_name: string
  updated_at: string
  events: DeliveryEvent[]
}

export interface DeliveryCreateInput {
  farmer: number
  crop?: number | null
  variety?: number | null
  vehicle?: number | null
  transporter?: number | null
  driver_name?: string
  driver_mobile?: string
  slip_number?: string
  delivery_date?: string | null
  remarks?: string
  record_arrival?: boolean
  client_request_id: string
}

export interface DeliveryUpdateInput {
  crop?: number | null
  variety?: number
  driver_name?: string
  driver_mobile?: string
  slip_number?: string
  delivery_date?: string
  remarks?: string
}

export type DeliveryFilters = Partial<
  Record<
    | 'search'
    | 'status'
    | 'weighment_status'
    | 'season'
    | 'farmer'
    | 'crop'
    | 'variety'
    | 'vehicle'
    | 'transporter'
    | 'village'
    | 'district'
    | 'date_from'
    | 'date_to'
    | 'ordering',
    string | number
  >
> & { page?: number; page_size?: number }

export interface DeliverySummary {
  season: { id: number; name: string; status: string } | null
  today: { date: string; by_status: Record<DeliveryStatus, number>; accepted_weight_kg: Decimal | number }
  open: { registered: number; at_factory: number; registered_without_vehicle: number }
  season_totals: {
    deliveries: number
    farmers: number
    vehicles: number
    accepted_weight_kg: Decimal | number
    by_status: Record<DeliveryStatus, number>
  } | null
  daily: { date: string; deliveries: number; accepted_weight_kg: Decimal | number }[]
}

export type ReportGroup = 'day' | 'village' | 'district' | 'variety' | 'status' | 'transporter' | 'farmer'

export interface ReportTotals {
  deliveries: number
  by_status: Record<DeliveryStatus, number>
  accepted_weight_kg: Decimal | number
  farmers: number
}

export interface DeliveryReport {
  group_by: ReportGroup
  rows: (ReportTotals & { key: string | number | null; label: string })[]
  totals: ReportTotals
}

export interface Receipt {
  factory_name: string
  copy_number: number
  printed_at: string
  printed_by: string
  delivery: DeliveryDetail
}

export interface OwnDelivery {
  id: number
  delivery_number: string
  season: SeasonSummary
  variety: VarietyRef
  vehicle_number: string
  crop_number: string
  slip_number: string
  delivery_date: string
  arrived_at: string | null
  status: DeliveryStatus
  status_label: string
  weighment_status: WeighmentStatus
  weighment_status_label: string
  accepted_weight_kg: Decimal | null
  status_reason: string
}

export interface OwnWeighment {
  slip_number: string
  weighbridge: string
  gross_kg: Decimal
  gross_at: string | null
  tare_kg: Decimal
  tare_at: string | null
  net_kg: Decimal
  confirmed_at: string | null
  /** A weight was typed in by the operator because the scale reading was not available. */
  manual: boolean
  /** A weight was changed after weighing, through an approved correction. */
  corrected: boolean
}

export interface OwnDeliveryDetail extends OwnDelivery {
  vehicle_type: string
  transporter_name: string
  driver_name: string
  accepted_at: string | null
  weighment: OwnWeighment | null
}
