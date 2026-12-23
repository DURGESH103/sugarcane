import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Building2,
  FileBarChart2,
  MessageSquareText,
  BadgeIndianRupee,
  Calculator,
  FileCheck2,
  HandCoins,
  Landmark,
  MinusCircle,
  NotebookTabs,
  Scale3d,
  Wallet,
  Bell,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  FilePenLine,
  Inbox,
  LifeBuoy,
  FileSearch,
  FileUp,
  Gauge,
  Keyboard,
  LayoutDashboard,
  Leaf,
  List,
  ListTree,
  Map,
  MapPin,
  PackagePlus,
  Ruler,
  Scale,
  ScanLine,
  SlidersHorizontal,
  ScrollText,
  ShieldCheck,
  Sprout,
  Truck,
  UserRound,
  Users,
  Warehouse,
  Wheat,
} from 'lucide-react'
import { PERMISSIONS, type Me, type Portal } from '@/features/auth/types'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  /** Shown when the user has this permission (or, given a list, any one of them). */
  permission?: string | string[]
  portals?: Portal[]
  end?: boolean
}

export interface NavSection {
  title?: string
  items: NavItem[]
}

/**
 * Staff navigation. Items appear only when the user's portal/permissions allow them,
 * and only for modules that exist - later phases add their sections here.
 */
export const STAFF_NAV: NavSection[] = [
  {
    items: [
      { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, portals: ['ADMIN'], end: true },
      { label: 'Dashboard', to: '/staff', icon: LayoutDashboard, portals: ['STAFF'], end: true },
    ],
  },
  {
    title: 'Farmers',
    items: [
      { label: 'Overview', to: '/farmers', icon: Sprout, permission: PERMISSIONS.FARMERS_VIEW, end: true },
      { label: 'Farmer list', to: '/farmers/list', icon: List, permission: PERMISSIONS.FARMERS_VIEW },
      {
        label: 'Pending registrations',
        to: '/farmers/pending',
        icon: ClipboardCheck,
        permission: [PERMISSIONS.FARMERS_VERIFY, PERMISSIONS.FARMERS_APPROVE],
      },
      { label: 'Document verification', to: '/farmers/documents', icon: FileSearch, permission: PERMISSIONS.FARMERS_VERIFY },
      { label: 'Change requests', to: '/farmers/change-requests', icon: FilePenLine, permission: PERMISSIONS.FARMERS_VIEW },
      { label: 'Import farmers', to: '/farmers/import', icon: FileUp, permission: PERMISSIONS.FARMERS_IMPORT },
      { label: 'Villages and talukas', to: '/farmers/locations', icon: MapPin, permission: PERMISSIONS.LOCATIONS_MANAGE },
    ],
  },
  {
    title: 'Land and crops',
    items: [
      { label: 'Land overview', to: '/land', icon: Leaf, permission: PERMISSIONS.LAND_VIEW, end: true },
      { label: 'Land records', to: '/land/list', icon: Map, permission: PERMISSIONS.LAND_VIEW },
      { label: 'Crops', to: '/land/crops', icon: ListTree, permission: PERMISSIONS.LAND_VIEW },
      { label: 'Varieties and units', to: '/land/masters', icon: Ruler, permission: PERMISSIONS.VARIETIES_MANAGE },
    ],
  },
  {
    title: 'Cane procurement',
    items: [
      { label: 'Delivery overview', to: '/deliveries', icon: Wheat, permission: PERMISSIONS.DELIVERIES_VIEW, end: true },
      { label: 'New delivery', to: '/deliveries/new', icon: PackagePlus, permission: PERMISSIONS.DELIVERIES_CREATE },
      { label: 'All deliveries', to: '/deliveries/list', icon: ClipboardList, permission: PERMISSIONS.DELIVERIES_VIEW },
      { label: 'Vehicles', to: '/deliveries/vehicles', icon: Truck, permission: [PERMISSIONS.DELIVERIES_VIEW, PERMISSIONS.VEHICLES_MANAGE] },
      { label: 'Transporters', to: '/deliveries/transporters', icon: Warehouse, permission: [PERMISSIONS.DELIVERIES_VIEW, PERMISSIONS.VEHICLES_MANAGE] },
      { label: 'Delivery reports', to: '/deliveries/reports', icon: BarChart3, permission: PERMISSIONS.DELIVERIES_VIEW },
    ],
  },
  {
    title: 'Weighbridge',
    items: [
      { label: 'Weighbridge overview', to: '/weighbridge', icon: Gauge, permission: PERMISSIONS.WEIGHBRIDGE_VIEW, end: true },
      { label: 'Weighment desk', to: '/weighbridge/desk', icon: Scale, permission: PERMISSIONS.WEIGHBRIDGE_WEIGH },
      { label: 'Weighments', to: '/weighbridge/records', icon: ScanLine, permission: PERMISSIONS.WEIGHBRIDGE_VIEW },
      { label: 'Corrections', to: '/weighbridge/corrections', icon: Keyboard, permission: PERMISSIONS.WEIGHBRIDGE_VIEW },
      { label: 'Devices', to: '/weighbridge/devices', icon: SlidersHorizontal, permission: PERMISSIONS.WEIGHBRIDGE_VIEW },
      { label: 'Weighbridge reports', to: '/weighbridge/reports', icon: BarChart3, permission: PERMISSIONS.WEIGHBRIDGE_VIEW },
    ],
  },
  {
    title: 'Finance',
    items: [
      { label: 'Finance overview', to: '/finance', icon: Wallet, permission: PERMISSIONS.FINANCE_VIEW, end: true },
      { label: 'Cane rates', to: '/finance/rates', icon: BadgeIndianRupee, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Payment calculation', to: '/finance/calculation', icon: Calculator, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Advances', to: '/finance/advances', icon: HandCoins, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Deductions', to: '/finance/deductions', icon: MinusCircle, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Adjustments', to: '/finance/adjustments', icon: Scale3d, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Payments', to: '/finance/payments', icon: Landmark, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Outstanding', to: '/finance/outstanding', icon: NotebookTabs, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Farmer ledger', to: '/finance/ledger', icon: NotebookTabs, permission: PERMISSIONS.FINANCE_VIEW },
      { label: 'Reconciliation', to: '/finance/reconciliation', icon: FileCheck2, permission: PERMISSIONS.FINANCE_VIEW },
    ],
  },
  {
    title: 'Reports',
    items: [
      {
        label: 'Report centre',
        to: '/reports',
        icon: FileBarChart2,
        permission: [PERMISSIONS.FARMERS_VIEW, PERMISSIONS.DELIVERIES_VIEW, PERMISSIONS.WEIGHBRIDGE_VIEW, PERMISSIONS.FINANCE_VIEW],
      },
    ],
  },
  {
    title: 'Farmer support',
    items: [
      { label: 'Complaints', to: '/support', icon: Inbox, permission: PERMISSIONS.COMPLAINTS_VIEW, end: true },
      { label: 'Help content', to: '/support/content', icon: LifeBuoy, permission: PERMISSIONS.COMPLAINTS_VIEW },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'Users', to: '/admin/users', icon: Users, permission: PERMISSIONS.USERS_VIEW },
      { label: 'Roles & permissions', to: '/admin/roles', icon: ShieldCheck, permission: PERMISSIONS.ROLES_VIEW },
      { label: 'Seasons', to: '/admin/seasons', icon: CalendarRange, permission: PERMISSIONS.SEASONS_MANAGE },
      { label: 'Audit trail', to: '/admin/audit-logs', icon: ScrollText, permission: PERMISSIONS.AUDIT_VIEW },
      { label: 'Factory details', to: '/admin/settings/factory', icon: Building2, permission: PERMISSIONS.SETTINGS_MANAGE },
      { label: 'Notification settings', to: '/admin/settings/notifications', icon: MessageSquareText, permission: PERMISSIONS.SETTINGS_MANAGE },
    ],
  },
  {
    title: 'Account',
    items: [
      { label: 'Notifications', to: '/notifications', icon: Bell },
      { label: 'My profile', to: '/profile', icon: UserRound },
    ],
  },
]

export function visibleNav(sections: NavSection[], user: Me, hasPermission: (code: string) => boolean): NavSection[] {
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          (!item.portals || item.portals.includes(user.role.portal)) &&
          (!item.permission || (Array.isArray(item.permission) ? item.permission : [item.permission]).some(hasPermission)),
      ),
    }))
    .filter((section) => section.items.length > 0)
}
