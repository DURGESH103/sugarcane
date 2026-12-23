import { useState } from 'react'
import { Plus, Truck, X } from 'lucide-react'
import { Badge, Button, SearchInput, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { cn } from '@/lib/cn'
import { useDebounced } from '@/lib/useDebounced'
import { useVehicles } from '../api'
import { displayRegistration, normalizeRegistration } from '../constants'
import type { Vehicle } from '../types'
import { VehicleFormDialog } from './VehicleFormDialog'

/**
 * Find a vehicle by number, or register a new one on the spot. Vehicles already carrying an open
 * delivery are shown but cannot be chosen (the server refuses a second open load).
 */
export function VehiclePicker({
  id,
  value,
  onChange,
  size = 'md',
  allowBusy,
}: {
  id: string
  value: Vehicle | null
  onChange: (vehicle: Vehicle | null) => void
  size?: 'md' | 'lg'
  /** The delivery being edited already holds this vehicle. */
  allowBusy?: string
}) {
  const { hasPermission } = useAuth()
  const [term, setTerm] = useState('')
  const [adding, setAdding] = useState(false)
  const debounced = useDebounced(term.trim(), 250)
  const searching = debounced.length >= 2
  const results = useVehicles({ search: debounced, page_size: 8 }, searching)
  const canAdd = hasPermission(PERMISSIONS.VEHICLES_MANAGE)

  if (value) {
    return (
      <div className={cn('flex items-center gap-3 rounded-lg border border-brand-200 bg-brand-50/50 px-3', size === 'lg' ? 'py-3' : 'py-2')}>
        <Truck className="size-5 text-brand-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-mono font-semibold text-slate-900">{displayRegistration(value.registration_number)}</p>
          <p className="truncate text-xs text-slate-500">
            {value.vehicle_type_label}
            {value.transporter ? ` · ${value.transporter.name}` : value.owner_name ? ` · ${value.owner_name}` : ''}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" icon={<X className="size-4" />} onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    )
  }

  const exact = results.data?.items.some((v) => v.registration_number === normalizeRegistration(debounced))

  return (
    <div className="space-y-2">
      <SearchInput id={id} label="Search vehicle number" placeholder="Vehicle number, e.g. BR 22 AB 1234" value={term} onChange={setTerm} inputSize={size} />
      {searching && (
        <div className="overflow-hidden rounded-lg border border-slate-200" aria-live="polite">
          {results.isLoading ? (
            <div className="p-3">
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100" aria-label="Matching vehicles">
              {results.data?.items.map((v) => {
                const busy = !!v.open_delivery_number && v.open_delivery_number !== allowBusy
                return (
                  <li key={v.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onChange(v)}
                      className={cn('flex w-full items-center gap-3 px-3 py-3 text-left', busy ? 'cursor-not-allowed bg-slate-50/60' : 'hover:bg-brand-50/60')}
                    >
                      <Truck className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono font-medium text-slate-900">{displayRegistration(v.registration_number)}</span>
                        <span className="block text-xs text-slate-500">
                          {v.vehicle_type_label}
                          {v.transporter ? ` · ${v.transporter.name}` : ''}
                        </span>
                      </span>
                      {busy && <Badge tone="warning">On delivery {v.open_delivery_number}</Badge>}
                    </button>
                  </li>
                )
              })}
              {!results.data?.items.length && <li className="p-3 text-sm text-slate-500">No vehicle with this number is registered.</li>}
              {canAdd && !exact && (
                <li>
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm font-medium text-brand-700 hover:bg-brand-50/60"
                  >
                    <Plus className="size-4" aria-hidden="true" /> Register {normalizeRegistration(debounced)} as a new vehicle
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      <VehicleFormDialog
        open={adding}
        onClose={() => setAdding(false)}
        initialNumber={debounced}
        onSaved={(v) => {
          setTerm('')
          onChange(v)
        }}
      />
    </div>
  )
}
