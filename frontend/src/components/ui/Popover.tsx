import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { cn } from '@/lib/cn'

interface TriggerProps {
  ref: Ref<HTMLButtonElement>
  onClick: () => void
  'aria-expanded': boolean
  'aria-controls': string
  'aria-haspopup': 'menu' | 'dialog'
}

interface PopoverProps {
  trigger: (props: TriggerProps) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'start' | 'end'
  role?: 'menu' | 'dialog'
  label: string
  panelClassName?: string
}

/** Anchored panel (menus, notification tray) with outside-click and Escape handling. */
export function Popover({ trigger, children, align = 'end', role = 'menu', label, panelClassName }: PopoverProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const close = useCallback(
    (restoreFocus = true) => {
      setOpen(false)
      if (restoreFocus) triggerEl?.focus()
    },
    [triggerEl],
  )

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !triggerEl?.contains(target)) close(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    const first = panelRef.current?.querySelector<HTMLElement>('[role="menuitem"], button, a, [tabindex="0"]')
    first?.focus()
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close, triggerEl])

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    if (role !== 'menu' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    if (!items.length) return
    event.preventDefault()
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <div className="relative">
      {trigger({ ref: setTriggerEl, onClick: () => setOpen((v) => !v), 'aria-expanded': open, 'aria-controls': id, 'aria-haspopup': role })}
      {open && (
        <div
          ref={panelRef}
          id={id}
          role={role}
          aria-label={label}
          onKeyDown={onPanelKeyDown}
          className={cn(
            'absolute top-full z-40 mt-2 animate-fade-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-raised',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children(() => close())}
        </div>
      )}
    </div>
  )
}

export function MenuItem({
  icon,
  children,
  onSelect,
  tone = 'default',
}: {
  icon?: ReactNode
  children: ReactNode
  onSelect: () => void
  tone?: 'default' | 'danger'
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors focus:outline-none',
        tone === 'danger' ? 'text-red-600 hover:bg-red-50 focus:bg-red-50' : 'text-slate-700 hover:bg-slate-50 focus:bg-slate-50',
      )}
    >
      {icon && (
        <span className="shrink-0 text-current opacity-70" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </button>
  )
}
