import { Bell, ChevronRight, IdCard, KeyRound, Phone, Sprout, UserRound } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Card } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { useOwnFarmerProfile } from '@/features/farmers/api'
import { FarmerStatusBadge } from '@/features/farmers/components/FarmerStatusBadge'
import { useUnreadCount } from '@/features/notifications/api'
import { greeting, maskMobile } from '@/lib/format'
import { RecentNotificationsCard, SecurityTip } from '../components/widgets'

export function FarmerDashboard() {
  const user = useCurrentUser()
  const unread = useUnreadCount().data ?? 0
  const record = useOwnFarmerProfile()
  const profile = record.data
  const shortcuts = [
    { to: '/farmer/record', label: 'My farmer record', icon: IdCard, meta: 'Details, bank account and documents' },
    { to: '/farmer/notifications', label: 'Notifications', icon: Bell, meta: unread ? `${unread} unread` : 'All read' },
    { to: '/farmer/profile', label: 'My profile', icon: UserRound, meta: 'Name and contact details' },
    { to: '/farmer/profile#security', label: 'Change password', icon: KeyRound, meta: 'Keep your account safe' },
  ]

  return (
    <div className="space-y-5">
      <section aria-label="Welcome" className="overflow-hidden rounded-card bg-brand-700 text-white shadow-card">
        <div className="relative px-5 py-6">
          <Sprout aria-hidden="true" className="absolute -right-4 -bottom-6 size-32 text-white/8" />
          <p className="text-sm text-brand-100">{greeting()},</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">{user.full_name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-brand-50">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="size-4" aria-hidden="true" /> {maskMobile(user.mobile)}
            </span>
            {user.is_mobile_verified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Not verified</Badge>}
          </div>
        </div>
      </section>

      {profile && (
        <Card className="px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-slate-500">Farmer ID</p>
              <p className="font-mono text-xl font-semibold text-slate-900">{profile.farmer_code ?? profile.application_ref}</p>
            </div>
            <FarmerStatusBadge status={profile.status} />
          </div>
          <p className="mt-2 text-sm text-slate-500">
            {profile.location.village_name}, Tal. {profile.location.taluka_name}
          </p>
          {profile.documents.some((d) => d.status === 'REJECTED') && (
            <p className="mt-2 text-sm text-red-700">
              A document was not accepted.{' '}
              <Link to="/farmer/record" className="font-medium underline">
                See details
              </Link>
            </p>
          )}
        </Card>
      )}

      <Card className="divide-y divide-slate-100">
        {shortcuts.map((s) => (
          <Link key={s.to} to={s.to} className="flex min-h-16 items-center gap-4 px-4 py-3 transition-colors hover:bg-slate-50">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
              <s.icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-slate-900">{s.label}</span>
              <span className="block text-sm text-slate-500">{s.meta}</span>
            </span>
            <ChevronRight className="size-5 text-slate-400" aria-hidden="true" />
          </Link>
        ))}
      </Card>

      <Card className="px-4 py-4 text-sm">
        <p className="font-medium text-slate-900">Your cane records</p>
        <p className="mt-1 text-slate-500">
          Your land, cane deliveries, weighment slips and payments will be shown here once the factory completes your grower registration.
        </p>
      </Card>

      <RecentNotificationsCard limit={3} />
      <SecurityTip />
    </div>
  )
}
