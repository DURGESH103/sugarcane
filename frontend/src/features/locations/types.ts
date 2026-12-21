export interface State {
  id: number
  code: string
  name: string
  is_union_territory: boolean
}

export interface District {
  id: number
  name: string
  state: number
}

export interface Taluka {
  id: number
  name: string
  district: number
  is_active: boolean
}

export interface Village {
  id: number
  name: string
  pincode: string
  is_active: boolean
  taluka: number
  taluka_name: string
  district: number
  district_name: string
  state_name: string
}

/** Address context embedded in farmer records. */
export interface LocationSummary {
  village: number
  village_name: string
  taluka: number
  taluka_name: string
  district: number
  district_name: string
  state: number
  state_name: string
}
