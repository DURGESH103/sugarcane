import { useQuery } from '@tanstack/react-query'
import { Activity, BellRing, Database, HardDrive, KeyRound, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Badge, Card, CardBody, CardHeader, EmptyState, ErrorState, SkeletonText } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { notificationsPathFor, profilePathFor, resolveAppLink } from '@/features/auth/portal'
import { useMarkRead, useNotifications } from '@/features/notifications/api'
import { NotificationItem } from '@/features/notifications/components/NotificationItem'
import { api } from '@/lib/api'
import { formatDateTime, formatRelative } from '@/lib/format'

export function RecentNotificationsCard({ limit = 5 }: { limit?: number }) {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const { data, isLoading, isError, refetch } = useNotifications({ page_size: limit })
  const markRead = useMarkRead()
  return (
    <Card>
      <CardHeader
        title="Notifications"
        actions={
          <Link to={notificationsPathFor(user)} className="text-sm font-medium text-brand-700 hover:underline">
            View all
          </Link>
        }
      />
      {isLoading && (
        <CardBody>
          <SkeletonText lines={4} />
        </CardBody>
      )}
      {isError && <ErrorState message="Notifications could not be loaded." onRetry={() => refetch()} />}
      {data && data.items.length === 0 && (
        <EmptyState icon={<BellRing className="size-6" />} title="No notifications" description="Updates about your account will appear here." />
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
    </Card>
  )
}

export function AccountSecurityCard() {
  const user = useCurrentUser()
  const rows = [
    { label: 'Role', value: <Badge tone="brand">{user.role.name}</Badge> },
    { label: 'Signed in', value: formatDateTime(user.last_login) },
    { label: 'Password last changed', value: user.password_changed_at ? formatRelative(user.password_changed_at) : 'Not recorded' },
    {
      label: 'Mobile',
      value: user.mobile ? (
        user.is_mobile_verified ? (
          <Badge tone="success">Verified</Badge>
        ) : (
          <Badge tone="warning">Not verified</Badge>
        )
      ) : (
        <span className="text-slate-400">Not added</span>
      ),
    },
  ]
  return (
    <Card>
      <CardHeader
        title="Your account"
        actions={
          <Link to={`${profilePathFor(user)}#security`} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
            <KeyRound className="size-4" aria-hidden="true" /> Security
          </Link>
        }
      />
      <CardBody>
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
              <dt className="text-slate-500">{r.label}</dt>
              <dd className="text-right font-medium text-slate-800">{r.value}</dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  )
}

interface Health {
  status: 'ok' | 'degraded'
  database: string
  cache: string
}

export function SystemStatusCard() {
  const { data, isLoading, isError, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<Health>('/health/'),
    refetchInterval: 60_000,
    retry: false,
  })
  const items = [
    { label: 'API server', icon: Activity, ok: !isError },
    { label: 'Database', icon: Database, ok: data?.database === 'ok' },
    { label: 'Cache & queue', icon: HardDrive, ok: data?.cache === 'ok' },
  ]
  return (
    <Card>
      <CardHeader title="System status" description={dataUpdatedAt ? `Checked ${formatRelative(new Date(dataUpdatedAt).toISOString())}` : undefined} />
      <CardBody>
        {isLoading ? (
          <SkeletonText lines={3} />
        ) : (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2.5 text-slate-700">
                  <item.icon className="size-4 text-slate-400" aria-hidden="true" />
                  {item.label}
                </span>
                {item.ok ? (
                  <Badge tone="success" dot>
                    Operational
                  </Badge>
                ) : (
                  <Badge tone="danger" dot>
                    Unavailable
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        )}
        {isError && (
          <button type="button" onClick={() => refetch()} className="mt-4 text-sm font-medium text-brand-700 hover:underline">
            Check again
          </button>
        )}
      </CardBody>
    </Card>
  )
}

export function SecurityTip() {
  return (
    <div className="flex items-start gap-3 rounded-card border border-accent-200 bg-accent-50/60 px-4 py-3 text-sm text-accent-900">
      <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent-600" aria-hidden="true" />
      <p>Never share your password or verification codes. Factory staff will never ask for them.</p>
    </div>
  )
}
