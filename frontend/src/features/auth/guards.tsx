import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { FullPageSpinner } from '@/components/ui'
import { useAuth } from './AuthProvider'
import { homePathFor, loginPathFor, postLoginPath } from './portal'
import type { Portal } from './types'

/** Requires a signed-in user. Sends users with a pending password change to /change-password. */
export function RequireAuth({ loginPortal, children }: { loginPortal?: Portal; children?: ReactNode }) {
  const { status, user, endedReason } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullPageSpinner label="Checking your session" />
  if (status === 'anonymous' || !user) {
    // After a deliberate sign-out the next person to sign in (often someone else on a shared
    // device) starts on their own home page, not on the page the previous user left open.
    const from = endedReason === 'signed_out' ? undefined : location.pathname + location.search
    return <Navigate to={loginPathFor(loginPortal)} replace state={from ? { from } : null} />
  }
  if (user.must_change_password && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />
  }
  return children ?? <Outlet />
}

/** Allows only the listed portals; other signed-in users see the Unauthorized page. */
export function RequirePortal({ portals, children }: { portals: Portal[]; children?: ReactNode }) {
  const { user } = useAuth()
  if (!user || !portals.includes(user.role.portal)) return <Navigate to="/unauthorized" replace />
  return children ?? <Outlet />
}

/** Allows the page when the user has the permission (or, given a list, any one of them). */
export function RequirePermission({ permission, children }: { permission: string | string[]; children?: ReactNode }) {
  const { hasPermission } = useAuth()
  const codes = Array.isArray(permission) ? permission : [permission]
  if (!codes.some(hasPermission)) return <Navigate to="/unauthorized" replace />
  return children ?? <Outlet />
}

/**
 * For sign-in pages: signed-in users move on, to the page they originally asked for
 * (kept in `location.state.from` by RequireAuth) or else their home page.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status, user } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullPageSpinner label="Checking your session" />
  if (status === 'authenticated' && user) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={postLoginPath(user, from)} replace />
  }
  return children
}

export function HomeRedirect() {
  const { status, user } = useAuth()
  if (status === 'loading') return <FullPageSpinner label="Checking your session" />
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={homePathFor(user)} replace />
}
