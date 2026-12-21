import type { FarmerFilters } from './types'

/** Filter keys kept in the URL, so filtered lists can be bookmarked and linked to. */
export const FILTER_KEYS = [
  'search',
  'status',
  'source',
  'district',
  'taluka',
  'registered_from',
  'registered_to',
  'bank_verified',
  'pending_documents',
  'needs_duplicate_review',
  'ordering',
] as const

export type FilterKey = (typeof FILTER_KEYS)[number]

export function filtersFromParams(params: URLSearchParams, pageSize = 20): FarmerFilters {
  const read = (key: FilterKey) => params.get(key) ?? ''
  const number = (key: FilterKey) => (/^\d+$/.test(read(key)) ? Number(read(key)) : '')
  const page = Number(params.get('page'))
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    page_size: pageSize,
    search: read('search') || undefined,
    status: read('status') || undefined,
    source: (read('source') as FarmerFilters['source']) || '',
    district: number('district'),
    taluka: number('taluka'),
    registered_from: read('registered_from') || undefined,
    registered_to: read('registered_to') || undefined,
    bank_verified: (read('bank_verified') as FarmerFilters['bank_verified']) || '',
    pending_documents: read('pending_documents') === 'true' ? 'true' : '',
    needs_duplicate_review: read('needs_duplicate_review') === 'true' ? 'true' : '',
    ordering: read('ordering') || undefined,
  }
}

/** Returns new params with `changes` applied; any filter change goes back to page 1. */
export function updateParams(params: URLSearchParams, changes: Partial<Record<FilterKey | 'page', string>>): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  if (!('page' in changes)) next.delete('page')
  return next
}

/** Number of active filters other than the search box and sort order. */
export function activeFilterCount(params: URLSearchParams): number {
  return FILTER_KEYS.filter((k) => k !== 'search' && k !== 'ordering' && params.get(k)).length
}

/** Query parameters for the export endpoint: the same filters as the list, without paging. */
export function exportParams(filters: FarmerFilters): Record<string, string | number | undefined> {
  const { page: _page, page_size: _size, ...rest } = filters
  return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === '' ? undefined : v]))
}
