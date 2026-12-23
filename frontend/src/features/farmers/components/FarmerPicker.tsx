import { useState } from 'react'
import { CheckCircle2, Search, X } from 'lucide-react'
import { Avatar, Button, SearchInput, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { maskMobile } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { useFarmers } from '../api'
import { toPicked, type PickedFarmer } from '../picked'
import type { FarmerListItem } from '../types'
import { FarmerStatusBadge } from './FarmerStatusBadge'

interface FarmerPickerProps {
  id: string
  value: PickedFarmer | null
  onChange: (farmer: PickedFarmer | null) => void
  /** Explains why a listed farmer cannot be chosen (shown instead of selecting). */
  disabledReason?: (farmer: FarmerListItem) => string | null
  size?: 'md' | 'lg'
  invalid?: boolean
  autoFocus?: boolean
}

/** Search by name, Farmer ID, application number or mobile and pick one farmer. */
export function FarmerPicker({ id, value, onChange, disabledReason, size = 'md', invalid, autoFocus }: FarmerPickerProps) {
  const [term, setTerm] = useState('')
  const debounced = useDebounced(term.trim(), 300)
  const searching = debounced.length >= 2
  const results = useFarmers({ page: 1, page_size: 8, search: debounced }, searching)

  if (value) {
    return (
      <div className={cn('flex items-center gap-3 rounded-lg border border-brand-200 bg-brand-50/50 px-3', size === 'lg' ? 'py-3' : 'py-2')}>
        <Avatar name={value.full_name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">{value.full_name}</p>
          <p className="truncate text-xs text-slate-500">
            <span className="font-mono">{value.farmer_code ?? value.application_ref}</span> · {value.village_name} · {maskMobile(value.mobile)}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" icon={<X className="size-4" />} onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <SearchInput
        id={id}
        label="Search farmer"
        placeholder="Name, Farmer ID or mobile number"
        value={term}
        onChange={setTerm}
        autoFocus={autoFocus}
        inputSize={size}
        invalid={invalid}
      />
      {searching && (
        <div className="overflow-hidden rounded-lg border border-slate-200" aria-live="polite">
          {results.isLoading ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : results.data?.items.length ? (
            <ul className="divide-y divide-slate-100" aria-label="Matching farmers">
              {results.data.items.map((f) => {
                const reason = disabledReason?.(f) ?? null
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      disabled={!!reason}
                      onClick={() => onChange(toPicked(f))}
                      className={cn(
                        'flex w-full items-start gap-3 px-3 py-3 text-left transition-colors',
                        reason ? 'cursor-not-allowed bg-slate-50/60' : 'hover:bg-brand-50/60 focus-visible:bg-brand-50',
                      )}
                    >
                      <Avatar name={f.full_name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-900">{f.full_name}</span>
                          <FarmerStatusBadge status={f.status} />
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500">
                          <span className="font-mono">{f.farmer_code ?? f.application_ref}</span> · {f.village_name} · {maskMobile(f.mobile)}
                        </span>
                        {reason && <span className="mt-1 block text-xs font-medium text-red-700">{reason}</span>}
                      </span>
                      {!reason && <CheckCircle2 className="mt-1 size-5 shrink-0 text-slate-300" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="flex items-center gap-2 p-3 text-sm text-slate-500">
              <Search className="size-4" aria-hidden="true" /> No farmer matches “{debounced}”.
            </p>
          )}
        </div>
      )}
      {!searching && <p className="text-xs text-slate-500">Type at least 2 characters.</p>}
    </div>
  )
}
