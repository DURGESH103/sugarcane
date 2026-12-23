import type { QueryClient } from '@tanstack/react-query'
import { persistQueryClient, type PersistedClient, type Persister } from '@tanstack/react-query-persist-client'

/**
 * Farmer portal offline cache: what the farmer last saw (dashboard, deliveries, payments, help…)
 * is kept on the device so it can be read without a signal. Only the farmer portal uses it; staff
 * screens never persist data. Everything is removed at sign-out and when the session ends.
 */
const CACHE_KEY = 'sc-farmer-cache'
const USER_KEY = 'sc-farmer-user'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const WRITE_DELAY_MS = 1000

interface CachedUser<U> {
  user: U
  savedAt: number
}

let enabled = false
let pending: ReturnType<typeof setTimeout> | null = null

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null // storage blocked (private mode, policy)
  }
}

/**
 * A localStorage persister whose delayed write is dropped once the cache is switched off, so a
 * write scheduled just before sign-out cannot put the data back afterwards.
 */
const persister: Persister = {
  persistClient: (client: PersistedClient) => {
    if (pending) clearTimeout(pending)
    pending = setTimeout(() => {
      pending = null
      if (!enabled) return
      try {
        storage()?.setItem(CACHE_KEY, JSON.stringify(client))
      } catch {
        // full or unavailable: the app still works, just without the offline copy
      }
    }, WRITE_DELAY_MS)
  },
  restoreClient: () => {
    const raw = storage()?.getItem(CACHE_KEY)
    if (!raw) return undefined
    try {
      return JSON.parse(raw) as PersistedClient
    } catch {
      return undefined
    }
  },
  removeClient: () => storage()?.removeItem(CACHE_KEY),
}

/** Starts keeping (and restores) the signed-in farmer's data. Returns a function that stops it. */
export function startFarmerCache<U extends { id: number }>(queryClient: QueryClient, user: U): () => void {
  enabled = true
  try {
    storage()?.setItem(USER_KEY, JSON.stringify({ user, savedAt: Date.now() } satisfies CachedUser<U>))
  } catch {
    // ignore
  }
  const [unsubscribe, restored] = persistQueryClient({
    queryClient,
    persister,
    maxAge: MAX_AGE_MS,
    // A different farmer on the same phone never sees the previous one's data.
    buster: `farmer-${user.id}`,
    dehydrateOptions: { shouldDehydrateQuery: (query) => query.state.status === 'success' },
  })
  // Saved data only fills the screen until the server answers: always fetch again when possible.
  void restored.then(() => queryClient.invalidateQueries())
  return () => {
    enabled = false
    unsubscribe()
  }
}

/** Removes everything the farmer portal kept on this device. */
export function clearFarmerCache() {
  enabled = false
  if (pending) clearTimeout(pending)
  pending = null
  const s = storage()
  s?.removeItem(CACHE_KEY)
  s?.removeItem(USER_KEY)
}

/** The farmer who last used the portal on this device, if their offline copy is still fresh. */
export function cachedFarmerUser<U>(): U | null {
  const raw = storage()?.getItem(USER_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as CachedUser<U>
    return Date.now() - parsed.savedAt <= MAX_AGE_MS ? parsed.user : null
  } catch {
    return null
  }
}
