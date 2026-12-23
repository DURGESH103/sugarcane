import { WifiOff } from 'lucide-react'
import { useAuth } from '@/features/auth/AuthProvider'
import { useOnline } from '@/lib/useOnline'

/** Tells the farmer that what they see was saved earlier and that changes need a connection. */
export function OfflineBanner() {
  const online = useOnline()
  const { offline } = useAuth()
  if (online && !offline) return null
  return (
    <div role="status" className="border-b border-amber-200 bg-amber-50 text-amber-900">
      <p className="mx-auto flex max-w-5xl items-start gap-2 px-4 py-2 text-sm">
        <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {online
            ? 'Connecting… Showing what was saved on this phone.'
            : 'You are offline. Showing what was last loaded on this phone. Sending or changing anything needs a connection.'}
        </span>
      </p>
    </div>
  )
}
