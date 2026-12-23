import { ScrollText, ShieldCheck, UserPlus, UserRoundX, Users, Wheat } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, SkeletonText, StatCard } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { actionTone } from '@/features/audit/actionTone'
import { useAuditLogs } from '@/features/audit/api'
import { ManagementOverview } from '@/features/reports/components/ManagementOverview'
import { useUserCount } from '@/features/users/api'
import { formatRelative, greeting } from '@/lib/format'
import { AccountSecurityCard, RecentNotificationsCard, SystemStatusCard } from '../components/widgets'

export function AdminDashboard() {
  const user = useCurrentUser()
  const { hasPermission } = useAuth()
  const canViewUsers = hasPermission(PERMISSIONS.USERS_VIEW)
  const canViewAudit = hasPermission(PERMISSIONS.AUDIT_VIEW)

  const active = useUserCount({ is_active: 'true' }, canViewUsers)
  const farmers = useUserCount({ portal: 'FARMER', is_active: 'true' }, canViewUsers)
  const inactive = useUserCount({ is_active: 'false' }, canViewUsers)

  const quickActions = [
    hasPermission(PERMISSIONS.USERS_CREATE) && {
      to: '/admin/users?new=1',
      label: 'Create a user',
      description: 'Add a staff member or farmer account',
      icon: UserPlus,
    },
    hasPermission(PERMISSIONS.ROLES_VIEW) && {
      to: '/admin/roles',
      label: 'Roles & permissions',
      description: 'Review what each role can do',
      icon: ShieldCheck,
    },
    canViewAudit && { to: '/admin/audit-logs', label: 'Audit trail', description: 'Sign-ins and administrative changes', icon: ScrollText },
  ].filter(Boolean) as { to: string; label: string; description: string; icon: typeof Users }[]

  return (
    <>
      <PageHeader title={`${greeting()}, ${user.full_name.split(' ')[0]}`} description={`${user.role.name} · Administration overview`} />

      <ManagementOverview />

      {canViewUsers && (
        <section aria-label="Account summary" className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Active accounts"
            value={active.data ?? '—'}
            loading={active.isLoading}
            icon={<Users className="size-5" />}
            hint="Staff and farmers who can sign in"
          />
          <StatCard
            label="Farmer accounts"
            value={farmers.data ?? '—'}
            loading={farmers.isLoading}
            tone="accent"
            icon={<Wheat className="size-5" />}
            hint="Active farmer portal logins"
          />
          <StatCard
            label="Deactivated accounts"
            value={inactive.data ?? '—'}
            loading={inactive.isLoading}
            tone="navy"
            icon={<UserRoundX className="size-5" />}
            hint="Kept for history; cannot sign in"
          />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {quickActions.length > 0 && (
            <Card>
              <CardHeader title="Quick actions" />
              <ul className="grid gap-px overflow-hidden rounded-b-card bg-slate-100 sm:grid-cols-3">
                {quickActions.map((a) => (
                  <li key={a.to} className="bg-white">
                    <Link to={a.to} className="flex h-full items-start gap-3 p-5 transition-colors hover:bg-slate-50">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700" aria-hidden="true">
                        <a.icon className="size-5" />
                      </span>
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{a.label}</span>
                        <span className="mt-0.5 block text-sm text-slate-500">{a.description}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {canViewAudit ? <RecentActivityCard /> : <RecentNotificationsCard />}
        </div>
        <div className="space-y-6">
          <SystemStatusCard />
          <AccountSecurityCard />
        </div>
      </div>
    </>
  )
}

function RecentActivityCard() {
  const { data, isLoading, isError, refetch } = useAuditLogs({ page: 1, page_size: 8 })
  return (
    <Card>
      <CardHeader
        title="Recent activity"
        description="Latest entries from the audit trail"
        actions={
          <Link to="/admin/audit-logs" className="text-sm font-medium text-brand-700 hover:underline">
            View all
          </Link>
        }
      />
      {isLoading && (
        <div className="px-5 py-4">
          <SkeletonText lines={5} />
        </div>
      )}
      {isError && <ErrorState message="Recent activity could not be loaded." onRetry={() => refetch()} />}
      {data && data.items.length === 0 && <EmptyState title="No activity recorded yet" />}
      {data && data.items.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {data.items.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
              <Badge tone={actionTone(entry.action)}>{entry.action_label}</Badge>
              <span className="min-w-0 flex-1 truncate text-slate-700">
                <span className="font-medium text-slate-900">{entry.actor_label || 'Unknown user'}</span>
                {entry.entity_label && entry.entity_label !== entry.actor_label && <span className="text-slate-500"> → {entry.entity_label}</span>}
              </span>
              <time dateTime={entry.created_at} className="text-xs whitespace-nowrap text-slate-400">
                {formatRelative(entry.created_at)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
