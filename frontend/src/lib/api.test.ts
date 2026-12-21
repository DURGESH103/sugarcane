import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, http, setSessionHandlers, tokenStore } from './api'

type Handler = (config: InternalAxiosRequestConfig) => { status: number; data?: unknown }

function useFakeServer(handler: Handler) {
  const calls: InternalAxiosRequestConfig[] = []
  const adapter: AxiosAdapter = async (config) => {
    calls.push(config)
    const { status, data } = handler(config)
    const response = { data, status, statusText: String(status), headers: {}, config, request: {} }
    if (status >= 400) throw new AxiosError(`HTTP ${status}`, String(status), config, {}, response)
    return response
  }
  http.defaults.adapter = adapter
  return calls
}

const session = { access: 'new-access', access_expires_at: '2030-01-01T00:00:00Z', user: { id: 1 } }

describe('api client', () => {
  const originalAdapter = http.defaults.adapter
  beforeEach(() => {
    tokenStore.set(null)
    document.cookie = 'sc_csrf=csrf-token; path=/'
  })
  afterEach(() => {
    http.defaults.adapter = originalAdapter
    setSessionHandlers({})
  })

  it('unwraps the success envelope', async () => {
    useFakeServer(() => ({ status: 200, data: { success: true, data: { ok: 1 } } }))
    await expect(api.get('/x/')).resolves.toEqual({ ok: 1 })
  })

  it('returns items and pagination for list endpoints', async () => {
    useFakeServer(() => ({ status: 200, data: { success: true, data: [1, 2], meta: { pagination: { page: 1, page_size: 2, total: 5, total_pages: 3 } } } }))
    const page = await api.page<number>('/x/')
    expect(page.items).toEqual([1, 2])
    expect(page.pagination.total).toBe(5)
  })

  it('attaches the in-memory access token', async () => {
    tokenStore.set('abc')
    const calls = useFakeServer(() => ({ status: 200, data: { success: true, data: null } }))
    await api.get('/x/')
    expect(AxiosHeaders.from(calls[0]!.headers).get('Authorization')).toBe('Bearer abc')
  })

  it('normalises server errors into ApiError with field messages', async () => {
    useFakeServer(() => ({
      status: 400,
      data: { success: false, error: { code: 'validation_error', message: 'Fix it', fields: { email: ['Bad email'] }, request_id: 'r1' } },
    }))
    const error = await api.post('/x/', {}).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, code: 'validation_error', message: 'Fix it', fields: { email: ['Bad email'] }, requestId: 'r1' })
  })

  it('reports network failures clearly', async () => {
    http.defaults.adapter = async (config) => {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config)
    }
    const error = await api.get('/x/').catch((e) => e)
    expect(error).toMatchObject({ code: 'network_error' })
  })

  it('refreshes once for concurrent 401s and retries each request', async () => {
    tokenStore.set('expired')
    let refreshes = 0
    const calls = useFakeServer((config) => {
      if (config.url === '/auth/token/refresh/') {
        refreshes++
        expect(AxiosHeaders.from(config.headers).get('X-CSRF-Token')).toBe('csrf-token')
        return { status: 200, data: { success: true, data: session } }
      }
      const auth = AxiosHeaders.from(config.headers).get('Authorization')
      return auth === 'Bearer new-access'
        ? { status: 200, data: { success: true, data: config.url } }
        : { status: 401, data: { success: false, error: { code: 'token_not_valid', message: 'expired' } } }
    })
    const onRefreshed = vi.fn()
    setSessionHandlers({ onRefreshed })
    const results = await Promise.all([api.get('/a/'), api.get('/b/'), api.get('/c/')])
    expect(results).toEqual(['/a/', '/b/', '/c/'])
    expect(refreshes).toBe(1)
    expect(onRefreshed).toHaveBeenCalledTimes(1)
    expect(tokenStore.get()).toBe('new-access')
    expect(calls.filter((c) => c.url === '/a/')).toHaveLength(2)
  })

  it('signals session expiry when refresh fails', async () => {
    tokenStore.set('expired')
    useFakeServer((config) =>
      config.url === '/auth/token/refresh/'
        ? { status: 401, data: { success: false, error: { code: 'session_expired', message: 'ended' } } }
        : { status: 401, data: { success: false, error: { code: 'token_not_valid', message: 'expired' } } },
    )
    const onExpired = vi.fn()
    setSessionHandlers({ onExpired })
    await expect(api.get('/a/')).rejects.toBeInstanceOf(ApiError)
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(tokenStore.get()).toBeNull()
  })

  it('does not try to refresh for sign-in requests', async () => {
    const calls = useFakeServer(() => ({ status: 401, data: { success: false, error: { code: 'x', message: 'no' } } }))
    await expect(api.post('/auth/login/', {}, { skipRefresh: true })).rejects.toBeInstanceOf(ApiError)
    expect(calls).toHaveLength(1)
  })

  it('notifies when a password change is required', async () => {
    useFakeServer(() => ({ status: 403, data: { success: false, error: { code: 'password_change_required', message: 'Change it' } } }))
    const onPasswordChangeRequired = vi.fn()
    setSessionHandlers({ onPasswordChangeRequired })
    await expect(api.get('/users/')).rejects.toMatchObject({ code: 'password_change_required' })
    expect(onPasswordChangeRequired).toHaveBeenCalled()
  })
})
