import { Bell, ShieldAlert, UserRound } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatRelative } from '@/lib/format'
import type { AppNotification } from '../types'

const categoryIcon = {
  SYSTEM: <Bell className="size-4" />,
  ACCOUNT: <UserRound className="size-4" />,
  SECURITY: <ShieldAlert className="size-4" />,
}

const categoryTone = {
  SYSTEM: 'bg-slate-100 text-slate-600',
  ACCOUNT: 'bg-accent-50 text-accent-700',
  SECURITY: 'bg-amber-50 text-amber-700',
}

export function NotificationItem({
  notification,
  onOpen,
  compact,
}: {
  notification: AppNotification
  onOpen: (n: AppNotification) => void
  compact?: boolean
}) {
  return (
    <button
      type="button"
      role={compact ? 'menuitem' : undefined}
      onClick={() => onOpen(notification)}
      className={cn(
        'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus:bg-slate-50 focus:outline-none',
        !notification.is_read && 'bg-brand-50/40',
      )}
    >
      <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', categoryTone[notification.category])} aria-hidden="true">
        {categoryIcon[notification.category]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn('text-sm text-slate-900', !notification.is_read && 'font-semibold')}>{notification.title}</span>
          {!notification.is_read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
        </span>
        {notification.body && <span className={cn('mt-0.5 block text-sm text-slate-500', compact && 'line-clamp-2')}>{notification.body}</span>}
        <span className="mt-1 block text-xs text-slate-400">{formatRelative(notification.created_at)}</span>
      </span>
    </button>
  )
}
