import { Bell, Home, IdCard, UserRound } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router'
import { FullPageSpinner } from '@/components/ui'
import { useUnreadCount } from '@/features/notifications/api'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { cn } from '@/lib/cn'
import { BrandMark, BrandName } from './Brand'
import { ProfileMenu } from './ProfileMenu'

const tabs = [
  { to: '/farmer', label: 'Home', icon: Home, end: true },
  { to: '/farmer/record', label: 'My record', icon: IdCard, end: false },
  { to: '/farmer/notifications', label: 'Alerts', icon: Bell, end: false },
  { to: '/farmer/profile', label: 'Profile', icon: UserRound, end: false },
]

/** Smartphone-first layout: compact app bar plus a bottom tab bar on phones, top links on larger screens. */
export function FarmerShell() {
  const unread = useUnreadCount().data ?? 0
  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <header className="pt-safe sticky top-0 z-20 border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
          <BrandMark className="size-9" />
          <BrandName subtitle="Farmer portal" />
          <nav aria-label="Farmer navigation" className="ml-6 hidden items-center gap-1 md:flex">
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100',
                  )
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <span className="hidden md:block">
              <NotificationBell />
            </span>
            <ProfileMenu />
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl px-4 pt-5 pb-28 focus:outline-none md:pb-10">
        <Suspense fallback={<FullPageSpinner />}>
          <Outlet />
        </Suspense>
      </main>

      <nav aria-label="Farmer navigation" className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white md:hidden">
        <ul className="grid grid-cols-4">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn('relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium', isActive ? 'text-brand-700' : 'text-slate-500')
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <span className="absolute top-0 h-0.5 w-10 rounded-full bg-brand-600" aria-hidden="true" />}
                    <span className="relative">
                      <tab.icon className="size-6" aria-hidden="true" />
                      {tab.icon === Bell && unread > 0 && (
                        <span className="absolute -top-1 -right-1.5 size-2.5 rounded-full bg-red-600 ring-2 ring-white" aria-hidden="true" />
                      )}
                    </span>
                    {tab.label}
                    {tab.icon === Bell && unread > 0 && <span className="sr-only">, {unread} unread</span>}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
