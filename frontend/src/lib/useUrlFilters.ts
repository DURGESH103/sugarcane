import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useDebounced } from './useDebounced'

/**
 * List filters kept in the URL (so a filtered list can be bookmarked, shared and survives refresh).
 * Changing any filter returns to page 1. The search box is debounced before it reaches the URL.
 */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])) as Record<K, string>
  const page = Number(params.get('page') ?? '1') || 1

  const set = (changes: Partial<Record<K | 'page', string>>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes) as [string, string | undefined][]) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  const [search, setSearch] = useState(params.get('search') ?? '')
  const debounced = useDebounced(search)
  useEffect(() => {
    if (debounced !== (params.get('search') ?? '')) set({ search: debounced } as Partial<Record<K | 'page', string>>)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const active = keys.filter((k) => k !== 'search' && values[k]).length
  const clear = () => {
    setSearch('')
    setParams(new URLSearchParams(), { replace: true })
  }

  /** Values ready for an API call: empty filters left out, numbers kept as strings. */
  const query = Object.fromEntries(Object.entries(values).filter(([, v]) => v)) as Partial<Record<K, string>>
  return { values, query, page, set, search, setSearch, active, clear }
}
