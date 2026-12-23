import { CircleCheck, Loader2, PlugZap, WifiOff } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import { capturable } from '../constants'
import type { LiveReading } from '../types'
import { ConnectionBadge } from './StatusBadges'

const big = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

/** The weight on the scale, large enough to read from across the cabin. */
export function LiveWeight({ live, deviceCode, loading }: { live: LiveReading | undefined; deviceCode: string; loading?: boolean }) {
  const reading = live?.reading
  const online = live?.connection === 'ONLINE'
  const stable = capturable(live)
  const invalid = reading && !reading.is_valid

  return (
    <section
      aria-label={`Live weight on ${deviceCode}`}
      className={cn(
        'rounded-card border-2 px-5 py-5 transition-colors sm:px-8',
        !online
          ? 'border-slate-300 bg-slate-100'
          : stable
            ? 'border-emerald-500 bg-emerald-50'
            : invalid
              ? 'border-red-400 bg-red-50'
              : 'border-amber-400 bg-amber-50',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold tracking-wide text-slate-600 uppercase">{deviceCode} · live weight</p>
        {live && <ConnectionBadge state={live.connection} />}
      </div>
      <p className="mt-2 text-right font-mono text-6xl font-bold tracking-tight text-slate-900 tabular-nums sm:text-7xl" aria-live="polite" aria-atomic="true">
        {reading && online ? (
          <>
            {big.format(Number(reading.weight_kg))}
            <span className="ml-3 text-3xl font-semibold text-slate-500">kg</span>
          </>
        ) : (
          <span className="text-4xl text-slate-400">— — —</span>
        )}
      </p>
      <p className="mt-3 flex min-h-6 items-center gap-2 text-base font-medium">
        {loading && !live ? (
          <>
            <Loader2 className="size-5 animate-spin text-slate-500" aria-hidden="true" /> Connecting…
          </>
        ) : !live || live.connection === 'NEVER' ? (
          <>
            <PlugZap className="size-5 text-slate-500" aria-hidden="true" /> The weighbridge agent has not connected. Use manual entry, or start the agent on
            the weighbridge PC.
          </>
        ) : !online ? (
          <>
            <WifiOff className="size-5 text-red-600" aria-hidden="true" />
            <span className="text-red-800">
              No signal from the weighbridge{live.last_seen_at ? ` since ${formatRelative(live.last_seen_at)}` : ''}. {live.agent_message}
            </span>
          </>
        ) : !reading ? (
          <span className="text-slate-600">Waiting for a reading…</span>
        ) : invalid ? (
          <span className="text-red-800">Reading not usable: {reading.invalid_reason}</span>
        ) : stable ? (
          <>
            <CircleCheck className="size-5 text-emerald-700" aria-hidden="true" />
            <span className="text-emerald-800">Stable — ready to capture</span>
          </>
        ) : (
          <>
            <Loader2 className="size-5 animate-spin text-amber-700" aria-hidden="true" />
            <span className="text-amber-900">Settling… wait for the vehicle to stand still</span>
          </>
        )}
      </p>
    </section>
  )
}
