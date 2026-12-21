import type { LucideIcon } from 'lucide-react'
import { Bell, ClipboardCheck, FileSearch, FileUp, LayoutDashboard, List, MapPin, ScrollText, ShieldCheck, Sprout, UserRound, Users } from 'lucide-react'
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
      { label: 'Import farmers', to: '/farmers/import', icon: FileUp, permission: PERMISSIONS.FARMERS_IMPORT },
      { label: 'Villages and talukas', to: '/farmers/locations', icon: MapPin, permission: PERMISSIONS.LOCATIONS_MANAGE },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'Users', to: '/admin/users', icon: Users, permission: PERMISSIONS.USERS_VIEW },
      { label: 'Roles & permissions', to: '/admin/roles', icon: ShieldCheck, permission: PERMISSIONS.ROLES_VIEW },
      { label: 'Audit trail', to: '/admin/audit-logs', icon: ScrollText, permission: PERMISSIONS.AUDIT_VIEW },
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
