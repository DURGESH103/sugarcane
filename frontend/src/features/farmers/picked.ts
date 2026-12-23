import type { FarmerListItem, FarmerStatus } from './types'

/** The few farmer fields a picker needs to show who was chosen. */
export interface PickedFarmer {
  id: number
  full_name: string
  farmer_code: string | null
  application_ref: string
  mobile: string
  village_name: string
  status: FarmerStatus
}

export function toPicked(f: Pick<FarmerListItem, 'id' | 'full_name' | 'farmer_code' | 'application_ref' | 'mobile' | 'village_name' | 'status'>): PickedFarmer {
  return {
    id: f.id,
    full_name: f.full_name,
    farmer_code: f.farmer_code,
    application_ref: f.application_ref,
    mobile: f.mobile,
    village_name: f.village_name,
    status: f.status,
  }
}
