import { useCallback, useEffect, useState } from 'react'

/** Seconds remaining until a resend/retry is allowed. */
export function useCountdown() {
  const [remaining, setRemaining] = useState(0)
  useEffect(() => {
    if (remaining <= 0) return
    const timer = window.setTimeout(() => setRemaining((r) => r - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [remaining])
  const start = useCallback((seconds: number) => setRemaining(Math.max(0, Math.floor(seconds))), [])
  return { remaining, start }
}
