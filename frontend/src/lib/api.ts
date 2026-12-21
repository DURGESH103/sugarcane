import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { readCookie } from './cookies'

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Do not attach the access token. */
    skipAuth?: boolean
    /** Do not try to refresh the session on 401. */
    skipRefresh?: boolean
    _retried?: boolean
  }
}

export interface Pagination {
  page: number
  page_size: number
  total: number
  total_pages: number
}

export interface Paginated<T> {
  items: T[]
  pagination: Pagination
}

interface ErrorBody {
  success: false
  error: { code: string; message: string; fields?: Record<string, string[]>; request_id?: string; retry_after?: number }
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string[]>
  readonly requestId?: string
  readonly retryAfter?: number

  constructor(init: { status: number; code: string; message: string; fields?: Record<string, string[]>; requestId?: string; retryAfter?: number }) {
    super(init.message)
    this.name = 'ApiError'
    this.status = init.status
    this.code = init.code
    this.fields = init.fields ?? {}
    this.requestId = init.requestId
    this.retryAfter = init.retryAfter
  }

  static from(error: unknown): ApiError {
    if (error instanceof ApiError) return error
    if (axios.isAxiosError(error)) {
      const body = error.response?.data as Partial<ErrorBody> | undefined
      if (body && body.success === false && body.error) {
        return new ApiError({
          status: error.response!.status,
          code: body.error.code,
          message: body.error.message,
          fields: body.error.fields,
          requestId: body.error.request_id,
          retryAfter: body.error.retry_after,
        })
      }
      if (!error.response) {
        return new ApiError({ status: 0, code: 'network_error', message: 'Unable to reach the server. Check your connection and try again.' })
      }
      return new ApiError({ status: error.response.status, code: 'http_error', message: `The server responded with an error (${error.response.status}).` })
    }
    return new ApiError({ status: 0, code: 'unknown', message: error instanceof Error ? error.message : 'Something went wrong.' })
  }
}

// ---------------------------------------------------------------- access token
// Kept in memory only (never localStorage) so injected scripts cannot read it later.
let accessToken: string | null = null

export const tokenStore = {
  get: () => accessToken,
  set: (token: string | null) => {
    accessToken = token
  },
}

export interface SessionPayload<U = unknown> {
  access: string
  access_expires_at: string
  user: U
}

interface SessionHandlers {
  onRefreshed?: (session: SessionPayload) => void
  onExpired?: () => void
  onPasswordChangeRequired?: () => void
}

let handlers: SessionHandlers = {}

export function setSessionHandlers(next: SessionHandlers) {
  handlers = next
}

export const http = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 20_000,
  headers: { Accept: 'application/json' },
})

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (!config.skipAuth && accessToken) {
    config.headers.set('Authorization', `Bearer ${accessToken}`)
  }
  return config
})

// ------------------------------------------------------------------- refresh
let refreshInFlight: Promise<SessionPayload> | null = null

async function performRefresh(): Promise<SessionPayload> {
  const csrf = readCookie('sc_csrf')
  if (!csrf) throw new ApiError({ status: 401, code: 'not_authenticated', message: 'You are not signed in.' })
  const response = await http.post<{ data: SessionPayload }>('/auth/token/refresh/', null, {
    headers: { 'X-CSRF-Token': csrf },
    skipAuth: true,
    skipRefresh: true,
  })
  return response.data.data
}

/** Refresh the session once, even when many requests (or several tabs) need it at the same time. */
export function refreshSession(): Promise<SessionPayload> {
  if (!refreshInFlight) {
    const run = () => performRefresh()
    const locked =
      typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks
        ? (navigator.locks.request('sc-auth-refresh', run) as Promise<SessionPayload>)
        : run()
    refreshInFlight = locked
      .then((session) => {
        accessToken = session.access
        handlers.onRefreshed?.(session)
        return session
      })
      .finally(() => {
        refreshInFlight = null
      })
  }
  return refreshInFlight
}

http.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config
    const status = error.response?.status
    if (status === 401 && config && !config.skipRefresh && !config._retried) {
      try {
        await refreshSession()
        config._retried = true
        return http.request(config)
      } catch {
        accessToken = null
        handlers.onExpired?.()
        throw ApiError.from(error)
      }
    }
    // File downloads ask for a Blob; their JSON error bodies arrive as one too.
    const data: unknown = error.response?.data
    if (error.response && typeof Blob !== 'undefined' && data instanceof Blob && data.type.includes('json')) {
      try {
        error.response.data = JSON.parse(await data.text())
      } catch {
        // keep the generic message
      }
    }
    const apiError = ApiError.from(error)
    if (status === 403 && apiError.code === 'password_change_required') {
      handlers.onPasswordChangeRequired?.()
    }
    throw apiError
  },
)

// ------------------------------------------------------------- typed helpers
type Params = Record<string, string | number | boolean | undefined | null>

function cleanParams(params?: Params) {
  if (!params) return undefined
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

function unwrap<T>(response: AxiosResponse<{ data: T }>): T {
  return response.data.data
}

export const api = {
  get: async <T>(url: string, params?: Params) => unwrap<T>(await http.get(url, { params: cleanParams(params) })),
  page: async <T>(url: string, params?: Params): Promise<Paginated<T>> => {
    const response = await http.get<{ data: T[]; meta: { pagination: Pagination } }>(url, { params: cleanParams(params) })
    return { items: response.data.data, pagination: response.data.meta.pagination }
  },
  post: async <T>(url: string, body?: unknown, config?: Parameters<typeof http.post>[2]) => {
    const response = await http.post(url, body, config)
    return (response.status === 204 ? undefined : response.data.data) as T
  },
  patch: async <T>(url: string, body?: unknown) => unwrap<T>(await http.patch(url, body)),
  put: async <T>(url: string, body?: unknown) => unwrap<T>(await http.put(url, body)),
}
