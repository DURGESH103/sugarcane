import type { LoginPortal, Me, Portal } from './types'

export function homePathFor(user: Pick<Me, 'role'>): string {
  switch (user.role.portal) {
    case 'ADMIN':
      return '/admin'
    case 'STAFF':
      return '/staff'
    case 'FARMER':
      return '/farmer'
  }
}

/**
 * Where to go right after signing in: the page the user originally asked for (when it is an
 * in-app path that belongs to their portal), otherwise their home page. A pending password
 * change always comes first.
 */
export function postLoginPath(user: Pick<Me, 'role' | 'must_change_password'>, from?: string | null): string {
  if (user.must_change_password) return '/change-password'
  const isInternal = !!from && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\')
  if (!isInternal || from === '/' || /^\/(admin\/|farmer\/)?login\b/.test(from)) return homePathFor(user)
  const isFarmerPath = from === '/farmer' || from.startsWith('/farmer/')
  if (isFarmerPath !== (user.role.portal === 'FARMER')) return homePathFor(user)
  return from
}

export function loginPathFor(portal: Portal | LoginPortal | undefined): string {
  switch (portal) {
    case 'ADMIN':
    case 'admin':
      return '/admin/login'
    case 'FARMER':
    case 'farmer':
      return '/farmer/login'
    default:
      return '/login'
  }
}

export function profilePathFor(user: Pick<Me, 'role'>): string {
  return user.role.portal === 'FARMER' ? '/farmer/profile' : '/profile'
}

export function notificationsPathFor(user: Pick<Me, 'role'>): string {
  return user.role.portal === 'FARMER' ? '/farmer/notifications' : '/notifications'
}

/** Notification links are written portal-neutral (e.g. "/profile"); map them to the user's portal. */
export function resolveAppLink(link: string, user: Pick<Me, 'role'>): string {
  if (user.role.portal !== 'FARMER') return link
  if (link === '/profile') return '/farmer/profile'
  if (link === '/notifications') return '/farmer/notifications'
  return link.startsWith('/farmer') ? link : '/farmer'
}
