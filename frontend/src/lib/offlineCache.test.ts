import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cachedFarmerUser, clearFarmerCache, startFarmerCache } from './offlineCache'

const farmer = { id: 5, full_name: 'Ganesh Patil', role: { portal: 'FARMER' } }

describe('farmer offline cache', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
  })
  afterEach(() => {
    clearFarmerCache()
    vi.useRealTimers()
  })

  it('keeps the farmer and their loaded data on the device', async () => {
    const client = new QueryClient()
    startFarmerCache(client, farmer)
    await vi.advanceTimersByTimeAsync(0) // restore step, then it starts listening
    client.setQueryData(['portal', 'dashboard'], { balance: '100.00' })
    await vi.advanceTimersByTimeAsync(1500)
    expect(cachedFarmerUser()).toEqual(farmer)
    expect(localStorage.getItem('sc-farmer-cache')).toContain('"balance":"100.00"')
  })

  it('restores the saved data into a new session of the same farmer', async () => {
    const first = new QueryClient()
    const stop = startFarmerCache(first, farmer)
    await vi.advanceTimersByTimeAsync(0)
    first.setQueryData(['portal', 'dashboard'], { balance: '100.00' })
    await vi.advanceTimersByTimeAsync(1500)
    stop()
    const second = new QueryClient()
    startFarmerCache(second, farmer)
    await vi.waitFor(() => expect(second.getQueryData(['portal', 'dashboard'])).toEqual({ balance: '100.00' }))
    // …but marked as old, so it is fetched again as soon as a screen uses it.
    await vi.waitFor(() => expect(second.getQueryState(['portal', 'dashboard'])?.isInvalidated).toBe(true))
  })

  it('does not show one farmer the data of another on the same phone', async () => {
    const first = new QueryClient()
    const stop = startFarmerCache(first, farmer)
    await vi.advanceTimersByTimeAsync(0)
    first.setQueryData(['portal', 'dashboard'], { balance: '100.00' })
    await vi.advanceTimersByTimeAsync(1500)
    stop()
    const other = new QueryClient()
    startFarmerCache(other, { ...farmer, id: 6 })
    await vi.advanceTimersByTimeAsync(50)
    expect(other.getQueryData(['portal', 'dashboard'])).toBeUndefined()
  })

  it('removes everything at sign-out, including a save that was about to happen', async () => {
    const client = new QueryClient()
    startFarmerCache(client, farmer)
    await vi.advanceTimersByTimeAsync(0)
    client.setQueryData(['portal', 'dashboard'], { balance: '100.00' })
    clearFarmerCache() // before the delayed save runs
    await vi.advanceTimersByTimeAsync(1500)
    expect(localStorage.getItem('sc-farmer-cache')).toBeNull()
    expect(cachedFarmerUser()).toBeNull()
  })

  it('forgets a saved farmer after seven days', () => {
    localStorage.setItem('sc-farmer-user', JSON.stringify({ user: farmer, savedAt: Date.now() - 8 * 86_400_000 }))
    expect(cachedFarmerUser()).toBeNull()
  })
})
