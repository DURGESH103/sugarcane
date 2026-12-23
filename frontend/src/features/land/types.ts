import type { FarmerStatus } from '@/features/farmers/types'
import type { LocationSummary } from '@/features/locations/types'
import type { SeasonSummary } from '@/features/seasons/types'

/** Decimal values arrive from the API as strings ("2.5000") so no precision is lost. */
export type Decimal = string

export interface FarmerRef {
  id: number
  farmer_code: string | null
  application_ref: string
  full_name: string
  relative_name: string
  mobile: string
  status: FarmerStatus
  status_label: string
  village_name: string
}

export interface VarietyRef {
  id: number
  code: string
  name: string
}

export interface AreaUnitRef {
  id: number
  code: string
  name: string
}

export interface CaneVariety extends VarietyRef {
  description: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface AreaUnit extends AreaUnitRef {
  hectares_per_unit: Decimal | null
  is_system: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export type IrrigationType = 'CANAL' | 'TUBE_WELL' | 'OPEN_WELL' | 'RIVER' | 'RAINFED' | 'OTHER'
export type CropType = 'PLANT' | 'RATOON'
export type CropStatus = 'REGISTERED' | 'HARVESTING' | 'HARVESTED' | 'CANCELLED'

export interface CropBrief {
  id: number
  registration_number: string
  season: SeasonSummary
  variety: VarietyRef
  crop_type: CropType
  crop_type_label: string
  planting_date: string
  planted_area: Decimal
  planted_area_hectares: Decimal | null
  expected_harvest_date: string
  harvest_completed_on: string | null
  status: CropStatus
  status_label: string
}

export interface LandRecord {
  id: number
  farmer: FarmerRef
  location: LocationSummary
  survey_number: string
  khata_number: string
  area: Decimal
  area_unit: AreaUnitRef
  area_hectares: Decimal | null
  irrigation_type: IrrigationType | ''
  irrigation_type_label: string
  remarks: string
  is_active: boolean
  archived_at: string | null
  archive_reason: string
  open_crops: CropBrief[]
  created_at: string
  updated_at: string
}

export interface CoHolder {
  id: number
  farmer: FarmerRef
  area: Decimal
  area_unit: AreaUnitRef
  khata_number: string
}

export interface LandDetail extends LandRecord {
  crops: CropBrief[]
  same_plot_elsewhere: CoHolder[]
  created_by_name: string
  archived_by_name: string
}

export interface LandInput {
  farmer?: number
  village: number
  survey_number: string
  khata_number: string
  area: string
  area_unit: number
  irrigation_type: IrrigationType | ''
  remarks: string
}

/** List filters as sent to the API (values usually come straight from the URL). */
export type LandFilters = Partial<
  Record<
    'search' | 'state' | 'farmer' | 'village' | 'district' | 'taluka' | 'season' | 'variety' | 'has_open_crop' | 'irrigation_type' | 'ordering',
    string | number
  >
> & { page?: number; page_size?: number }

export interface Crop extends CropBrief {
  land: {
    id: number
    survey_number: string
    khata_number: string
    village: number
    village_name: string
    area: Decimal
    area_unit: AreaUnitRef
    is_active: boolean
  }
  farmer: FarmerRef
  harvest_started_on: string | null
  status_reason: string
  remarks: string
  delivery_count: number
  created_at: string
  updated_at: string
}

export interface CropInput {
  land?: number
  season?: number
  variety: number
  crop_type: CropType
  planting_date: string
  planted_area: string
  expected_harvest_date: string
  harvest_completed_on?: string | null
  remarks: string
}

export type CropFilters = Partial<
  Record<
    'search' | 'status' | 'season' | 'farmer' | 'land' | 'variety' | 'village' | 'district' | 'crop_type' | 'harvest_from' | 'harvest_to' | 'ordering',
    string | number
  >
> & { page?: number; page_size?: number }

export interface CropHistoryEntry {
  id: number
  from_status: CropStatus | ''
  from_status_label: string
  to_status: CropStatus
  to_status_label: string
  actor_label: string
  remarks: string
  created_at: string
}

export interface LandSummary {
  season: { id: number; name: string; status: string } | null
  land: {
    active_records: number
    farmers_with_land: number
    total_hectares: Decimal | number
    records_without_hectares: number
    archived_records: number
  }
  crops: {
    by_status: Record<CropStatus, number>
    total: number
    planted_hectares: Decimal | number
    crops_without_hectares?: number
    farmers?: number
    harvest_due_30_days?: number
    harvest_overdue?: number
    ratoon?: number
  }
  by_variety: { variety_id: number; code: string; name: string; crops: number; hectares: Decimal | number }[]
}

export interface OwnLand {
  id: number
  location: LocationSummary
  survey_number: string
  khata_number: string
  area: Decimal
  area_unit: AreaUnitRef
  area_hectares: Decimal | null
  irrigation_type: IrrigationType | ''
  irrigation_type_label: string
  crops: (CropBrief & { harvest_started_on: string | null })[]
}
