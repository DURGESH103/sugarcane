import { useState } from 'react'
import { BellRing, CheckCheck } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button, Card, EmptyState, ErrorState, PageHeader, Pagination, SkeletonText } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { resolveAppLink } from '@/features/auth/portal'
import { cn } from '@/lib/cn'
import { useMarkAllRead, useMarkRead, useNotifications, useUnreadCount } from '../api'
import { NotificationItem } from '../components/NotificationItem'

export function NotificationsPage() {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const { data, isLoading, isError, refetch, isFetching } = useNotifications({ page, page_size: 20, unread: unreadOnly })
  const unread = useUnreadCount().data ?? 0
  const markRead = useMarkRead()
  const markAll = useMarkAllRead()

  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : 'You are all caught up.'}
        actions={
          <Button variant="outline" icon={<CheckCheck className="size-4" />} disabled={!unread} loading={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        }
      />
      <Card>
        <div role="tablist" aria-label="Filter notifications" className="flex gap-1 border-b border-slate-100 px-3 pt-2">
          {[
            { key: false, label: 'All' },
            { key: true, label: 'Unread' },
          ].map((tab) => (
            <button
              key={tab.label}
              role="tab"
              type="button"
              aria-selected={unreadOnly === tab.key}
              onClick={() => {
                setUnreadOnly(tab.key)
                setPage(1)
              }}
              className={cn(
                '-mb-px border-b-2 px-3 py-2.5 text-sm font-medium',
                unreadOnly === tab.key ? 'border-brand-600 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {isLoading && (
          <div className="p-5">
            <SkeletonText lines={6} />
          </div>
        )}
        {isError && <ErrorState onRetry={() => refetch()} />}
        {data && data.items.length === 0 && (
          <EmptyState icon={<BellRing className="size-6" />} title={unreadOnly ? 'No unread notifications' : 'No notifications yet'} />
        )}
        {data && data.items.length > 0 && (
          <div className="divide-y divide-slate-100">
            {data.items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                onOpen={(item) => {
                  if (!item.is_read) markRead.mutate(item.id)
                  if (item.link) navigate(resolveAppLink(item.link, user))
                }}
              />
            ))}
          </div>
        )}
        <Pagination meta={data?.pagination} onPageChange={setPage} disabled={isFetching} />
      </Card>
    </>
  )
}
