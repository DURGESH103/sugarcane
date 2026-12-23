import { Bell, ChevronRight, IdCard, KeyRound, LifeBuoy, LogOut, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Card } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { UserAvatar } from '@/features/auth/components/UserAvatar'
import { useUnreadCount } from '@/features/notifications/api'
import { maskMobile } from '@/lib/format'

/** "Me" tab: the farmer's record, account and sign-out in one place. */
export function FarmerMePage() {
  const user = useCurrentUser()
  const { logout } = useAuth()
  const navigate = useNavigate()
  const unread = useUnreadCount().data ?? 0
  const links = [
    { to: '/farmer/record', label: 'My farmer record', meta: 'Details, bank account, documents and change requests', icon: IdCard },
    { to: '/farmer/notifications', label: 'Notifications', meta: unread ? `${unread} unread` : 'All read', icon: Bell },
    { to: '/farmer/profile', label: 'My account', meta: 'Photo, sign-in details and sessions', icon: UserRound },
    { to: '/farmer/profile#security', label: 'Change password', meta: 'Or sign in with an SMS code', icon: KeyRound },
    { to: '/farmer/help', label: 'Help and complaints', meta: 'Contact the factory', icon: LifeBuoy },
  ]
  return (
    <div className="space-y-4">
      <Card className="flex items-center gap-4 px-4 py-4">
        <UserAvatar name={user.full_name} version={user.photo_updated_at} size="lg" />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-slate-900">{user.full_name}</h1>
          <p className="text-sm text-slate-500">{maskMobile(user.mobile)}</p>
        </div>
      </Card>
      <Card className="divide-y divide-slate-100">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="flex min-h-16 items-center gap-4 px-4 py-3 hover:bg-slate-50">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
              <l.icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-slate-900">{l.label}</span>
              <span className="block text-sm text-slate-500">{l.meta}</span>
            </span>
            <ChevronRight className="size-5 text-slate-400" aria-hidden="true" />
          </Link>
        ))}
      </Card>
      <Card>
        <button
          type="button"
          onClick={async () => {
            await logout()
            navigate('/farmer/login', { replace: true })
          }}
          className="flex min-h-14 w-full items-center gap-4 px-4 text-left text-[15px] font-medium text-red-700 hover:bg-red-50"
        >
          <LogOut className="size-5" aria-hidden="true" /> Sign out
        </button>
      </Card>
    </div>
  )
}
