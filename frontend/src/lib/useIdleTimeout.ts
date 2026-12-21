import { useEffect, useRef } from 'react'

const EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const

/** Calls `onIdle` once after `ms` without user interaction. */
export function useIdleTimeout(ms: number, onIdle: () => void) {
  const callback = useRef(onIdle)
  useEffect(() => {
    callback.current = onIdle
  }, [onIdle])

  useEffect(() => {
    let timer = window.setTimeout(() => callback.current(), ms)
    const reset = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => callback.current(), ms)
    }
    EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      EVENTS.forEach((e) => window.removeEventListener(e, reset))
    }
  }, [ms])
}
