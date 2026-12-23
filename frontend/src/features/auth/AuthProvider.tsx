import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { http, refreshSession, setSessionHandlers, tokenStore, type SessionPayload } from '@/lib/api'
import { readCookie } from '@/lib/cookies'
import { authApi } from './api'
import type { LoginPortal, Me, Session } from './types'

type Status = 'loading' | 'authenticated' | 'anonymous'

interface AuthContextValue {
  status: Status
  user: Me | null
  /** Set when the session ended on its own (expiry, revocation, sign-out in another tab). */
  endedReason: 'expired' | 'signed_out' | null
  login: (portal: LoginPortal, identifier: string, password: string) => Promise<Me>
  loginWithOtp: (mobile: string, code: string) => Promise<Me>
  applySession: (session: Session) => void
  setUser: (user: Me) => void
  logout: () => Promise<void>
  hasPermission: (code: string) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)
const CHANNEL = 'sc-auth'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  // Without the CSRF cookie there is no refresh cookie either, so we know immediately that nobody is signed in.
  const [status, setStatus] = useState<Status>(() => (readCookie('sc_csrf') ? 'loading' : 'anonymous'))
  const [user, setUserState] = useState<Me | null>(null)
  const [endedReason, setEndedReason] = useState<'expired' | 'signed_out' | null>(null)
  const channelRef = useRef<BroadcastChannel | null>(null)

  const clearLocal = useCallback(
    (reason: 'expired' | 'signed_out' | null) => {
      tokenStore.set(null)
      setUserState(null)
      setStatus('anonymous')
      setEndedReason(reason)
      queryClient.clear()
    },
    [queryClient],
  )

  const applySession = useCallback((session: Session | SessionPayload) => {
    tokenStore.set(session.access)
    setUserState(session.user as Me)
    setStatus('authenticated')
    setEndedReason(null)
  }, [])

  // Wire the HTTP client's session events to React state.
  useEffect(() => {
    setSessionHandlers({
      onRefreshed: (session) => setUserState(session.user as Me),
      onExpired: () => clearLocal('expired'),
      onPasswordChangeRequired: () => setUserState((u) => (u ? { ...u, must_change_password: true } : u)),
    })
    return () => setSessionHandlers({})
  }, [clearLocal])

  // Restore an existing session on page load (refresh cookie -> new access token).
  useEffect(() => {
    let cancelled = false
    if (!readCookie('sc_csrf')) return
    refreshSession()
      .then((session) => !cancelled && applySession(session))
      .catch(() => !cancelled && setStatus('anonymous'))
    return () => {
      cancelled = true
    }
  }, [applySession])

  // Keep tabs in sync: signing out in one tab signs out the others.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (event) => {
      if (event.data === 'logout') clearLocal('signed_out')
    }
    channelRef.current = channel
    return () => channel.close()
  }, [clearLocal])

  const login = useCallback(
    async (portal: LoginPortal, identifier: string, password: string) => {
      const session = await authApi.login(portal, identifier, password)
      applySession(session)
      return session.user
    },
    [applySession],
  )

  const loginWithOtp = useCallback(
    async (mobile: string, code: string) => {
      const session = await authApi.verifyOtp(mobile, code)
      applySession(session)
      return session.user
    },
    [applySession],
  )

  const logout = useCallback(async () => {
    const csrf = readCookie('sc_csrf')
    try {
      await http.post('/auth/logout/', null, { headers: csrf ? { 'X-CSRF-Token': csrf } : {}, skipRefresh: true })
    } catch {
      // Even if the server call fails, the local session is cleared.
    }
    channelRef.current?.postMessage('logout')
    clearLocal('signed_out')
  }, [clearLocal])

  const hasPermission = useCallback((code: string) => !!user && (user.role.code === 'SUPER_ADMIN' || user.permissions.includes(code)), [user])

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, endedReason, login, loginWithOtp, applySession, setUser: setUserState, logout, hasPermission }),
    [status, user, endedReason, login, loginWithOtp, applySession, logout, hasPermission],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** For components that only render inside authenticated routes. */
// eslint-disable-next-line react-refresh/only-export-components
export function useCurrentUser(): Me {
  const { user } = useAuth()
  if (!user) throw new Error('useCurrentUser requires an authenticated session')
  return user
}
