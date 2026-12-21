import { Bell, CheckCheck } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button, Popover, Skeleton } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { notificationsPathFor, resolveAppLink } from '@/features/auth/portal'
import { cn } from '@/lib/cn'
import { useMarkAllRead, useMarkRead, useNotifications, useUnreadCount } from '../api'
import type { AppNotification } from '../types'
import { NotificationItem } from './NotificationItem'

export function NotificationBell({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const unread = useUnreadCount()
  const markRead = useMarkRead()
  const markAll = useMarkAllRead()
  const count = unread.data ?? 0

  return (
    <Popover
      label="Notifications"
      role="dialog"
      panelClassName="w-[calc(100vw-1.5rem)] max-w-sm -right-12 sm:right-0"
      trigger={(props) => (
        <button
          {...props}
          type="button"
          aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
          className={cn(
            'relative inline-flex size-10 items-center justify-center rounded-lg transition-colors',
            tone === 'dark' ? 'text-white/80 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800',
          )}
        >
          <Bell className="size-5" />
          {count > 0 && (
            <span
              className="absolute top-1.5 right-1.5 flex min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-4.5 font-semibold text-white ring-2 ring-white"
              aria-hidden="true"
            >
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <NotificationTray
          onOpen={(n) => {
            if (!n.is_read) markRead.mutate(n.id)
            close()
            if (n.link) navigate(resolveAppLink(n.link, user))
          }}
          onMarkAll={() => markAll.mutate()}
          markingAll={markAll.isPending}
          unread={count}
          onViewAll={() => {
            close()
            navigate(notificationsPathFor(user))
          }}
        />
      )}
    </Popover>
  )
}

function NotificationTray({
  onOpen,
  onMarkAll,
  markingAll,
  unread,
  onViewAll,
}: {
  onOpen: (n: AppNotification) => void
  onMarkAll: () => void
  markingAll: boolean
  unread: number
  onViewAll: () => void
}) {
  const { data, isLoading, isError, refetch } = useNotifications({ page_size: 6 })
  return (
    <div>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-900">Notifications</p>
        {unread > 0 && (
          <Button variant="ghost" size="sm" icon={<CheckCheck className="size-4" />} onClick={onMarkAll} loading={markingAll}>
            Mark all read
          </Button>
        )}
      </div>
      <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
        {isLoading &&
          [0, 1, 2].map((i) => (
            <div key={i} className="space-y-2 px-4 py-3">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        {isError && (
          <div className="px-4 py-6 text-center text-sm text-slate-500">
            Could not load notifications.{' '}
            <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => refetch()}>
              Retry
            </button>
          </div>
        )}
        {data?.items.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">You're all caught up.</p>}
        {data?.items.map((n) => (
          <NotificationItem key={n.id} notification={n} onOpen={onOpen} compact />
        ))}
      </div>
      <div className="border-t border-slate-100 p-2">
        <Button variant="ghost" size="sm" fullWidth onClick={onViewAll}>
          View all notifications
        </Button>
      </div>
    </div>
  )
}
