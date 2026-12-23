import type { OwnDelivery } from '@/features/procurement/types'

export type ComplaintStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED'
export type ComplaintCategory = 'PAYMENT' | 'WEIGHMENT' | 'DELIVERY' | 'PROFILE' | 'LAND' | 'OTHER'

export interface ComplaintAttachment {
  id: number
  original_name: string
  content_type: string
  size: number
  message: number | null
  created_at: string
}

export interface ComplaintMessage {
  id: number
  author_label: string
  from_farmer: boolean
  internal: boolean
  body: string
  status_change: ComplaintStatus | ''
  status_change_label: string
  created_at: string
}

export interface ComplaintFarmer {
  id: number
  farmer_code: string | null
  full_name: string
  mobile: string
  village_name: string
}

export interface ComplaintListItem {
  id: number
  number: string
  category: ComplaintCategory
  category_label: string
  subject: string
  status: ComplaintStatus
  status_label: string
  delivery: number | null
  delivery_number: string
  payment: number | null
  payment_number: string
  unread_by_farmer: boolean
  reopen_count: number
  created_at: string
  last_activity_at: string
  resolved_at: string | null
  closed_at: string | null
  // Staff list only
  farmer?: ComplaintFarmer
  assigned_to_name?: string
  unread_by_staff?: boolean
}

export interface ComplaintDetail extends ComplaintListItem {
  description: string
  messages: ComplaintMessage[]
  attachments: ComplaintAttachment[]
  can_reopen: boolean
}

export interface ComplaintSummary {
  open: number
  in_progress: number
  unread: number
  unassigned: number
  mine: number
  handlers: { id: number; name: string }[]
}

export interface PortalContact {
  phone: string
  alternate_phone: string
  email: string
  address: string
  office_hours: string
  notes: string
  updated_at: string | null
}

export interface FAQ {
  id: number
  question: string
  answer: string
  order: number
  is_active: boolean
}

export interface HelpContent {
  contact: PortalContact
  faqs: FAQ[]
  categories: { value: ComplaintCategory; label: string }[]
  reopen_days: number
}

export interface FarmerDashboardData {
  farmer: {
    farmer_code: string | null
    application_ref: string
    full_name: string
    status: string
    status_label: string
    village_name: string
  }
  supply: { deliveries: number; accepted_deliveries: number; accepted_kg: string }
  money: {
    total_payable: string
    received: string
    advances: string
    deductions: string
    balance: string
    not_yet_priced: number
  }
  recent_deliveries: OwnDelivery[]
  notifications: {
    unread: number
    latest: { id: number; title: string; body: string; link: string; read: boolean; created_at: string }[]
  }
  open_complaints: number
  unread_complaints: number
  pending_change_request: boolean
}
