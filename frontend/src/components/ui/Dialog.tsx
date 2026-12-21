import { useEffect, useId, useRef, type ReactNode } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Button, IconButton } from './Button'

function useNativeDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // Prefer the field marked data-autofocus over the browser's default (the close button).
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
      document.documentElement.style.overflow = 'hidden'
    } else if (!open && dialog.open) {
      dialog.close()
    }
    return () => {
      if (open) document.documentElement.style.overflow = ''
    }
  }, [open])
  const handlers = {
    onCancel: (event: React.SyntheticEvent) => {
      event.preventDefault()
      onClose()
    },
    onMouseDown: (event: React.MouseEvent<HTMLDialogElement>) => {
      if (event.target === ref.current) onClose()
    },
  }
  return { ref, handlers }
}

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  const { ref, handlers } = useNativeDialog(open, onClose)
  const titleId = useId()
  const descId = useId()
  const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' }
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={cn(
        'm-0 mt-auto w-full max-w-none rounded-t-2xl bg-white p-0 text-slate-800 shadow-raised backdrop:backdrop-blur-[1px] sm:m-auto sm:rounded-2xl',
        widths[size],
      )}
      {...handlers}
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 id={titleId} className="text-base font-semibold text-slate-900">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-sm text-slate-500">
                  {description}
                </p>
              )}
            </div>
            <IconButton label="Close" onClick={onClose} className="-mt-1 -mr-2">
              <X className="size-5" />
            </IconButton>
          </div>
          {children && <div className="overflow-y-auto px-5 py-4">{children}</div>}
          {footer && (
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  )
}

interface DrawerProps extends Omit<ModalProps, 'size'> {
  side?: 'right' | 'left'
  width?: string
  hideHeader?: boolean
  className?: string
}

/** Side panel for forms and details. Full-screen width on phones. */
export function Drawer({ open, onClose, title, description, children, footer, side = 'right', width = 'sm:max-w-lg', hideHeader, className }: DrawerProps) {
  const { ref, handlers } = useNativeDialog(open, onClose)
  const titleId = useId()
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={cn(
        'fixed inset-y-0 m-0 h-dvh max-h-none w-full max-w-none p-0 shadow-raised',
        side === 'right' ? 'right-0 left-auto animate-slide-in-right' : 'left-0 animate-slide-in-left',
        width,
        className ?? 'bg-white text-slate-800',
      )}
      {...handlers}
    >
      {open && (
        <div className="flex h-full flex-col">
          {hideHeader ? (
            <h2 id={titleId} className="sr-only">
              {title}
            </h2>
          ) : (
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))]">
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold text-slate-900">
                  {title}
                </h2>
                {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
              </div>
              <IconButton label="Close" onClick={onClose} className="-mt-1 -mr-2">
                <X className="size-5" />
              </IconButton>
            </div>
          )}
          <div className={cn('flex-1 overflow-y-auto', !hideHeader && 'px-5 py-5')}>{children}</div>
          {footer && (
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  )
}

/** Footer rendered inside a Modal/Drawer body (sticks to the bottom while the content scrolls). */
export function DialogFooter({ children, inset = 'modal' }: { children: ReactNode; inset?: 'modal' | 'drawer' }) {
  return (
    <div
      className={cn(
        'sticky bottom-0 z-10 mt-6 flex flex-col-reverse gap-2 border-t border-slate-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end',
        inset === 'drawer' ? '-mx-5 -mb-5' : '-mx-5 -mb-4',
      )}
    >
      {children}
    </div>
  )
}

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel?: string
  tone?: 'danger' | 'primary'
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', tone = 'danger', loading, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      size="sm"
      title={
        <span className="flex items-center gap-2">
          {tone === 'danger' && <AlertTriangle className="size-5 text-red-500" aria-hidden="true" />}
          {title}
        </span>
      }
      footer={
        <>
          <Button variant="outline" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-600">{message}</div>
    </Modal>
  )
}
