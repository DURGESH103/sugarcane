import { useEffect, useState } from 'react'
import { ChevronsLeft, ChevronsRight, Menu, X } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { Drawer, FullPageSpinner, IconButton, useToast } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { loginPathFor } from '@/features/auth/portal'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { useIdleTimeout } from '@/lib/useIdleTimeout'
import { cn } from '@/lib/cn'
import { BrandMark, BrandName } from './Brand'
import { STAFF_NAV, visibleNav, type NavSection } from './navigation'
import { ProfileMenu } from './ProfileMenu'

const COLLAPSE_KEY = 'sc.sidebar.collapsed'
const IDLE_MINUTES = 30

function NavList({ sections, collapsed, onNavigate }: { sections: NavSection[]; collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      {sections.map((section, i) => (
        <div key={section.title ?? i}>
          {section.title && !collapsed && <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-white/40 uppercase">{section.title}</p>}
          {section.title && collapsed && <div className="mx-3 mb-2 border-t border-white/10" aria-hidden="true" />}
          <ul className="space-y-1">
            {section.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                      collapsed && 'justify-center px-0',
                      isActive ? 'bg-brand-600 text-white shadow-sm' : 'text-white/70 hover:bg-white/8 hover:text-white',
                    )
                  }
                >
                  <item.icon className="size-[18px] shrink-0" aria-hidden="true" />
                  <span className={cn(collapsed && 'sr-only')}>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function SidebarFooter({ collapsed }: { collapsed: boolean }) {
  const user = useCurrentUser()
  if (collapsed) return null
  return (
    <div className="border-t border-white/10 px-5 py-4">
      <p className="truncate text-xs text-white/50">Signed in as</p>
      <p className="truncate text-sm font-medium text-white/90">{user.full_name}</p>
      <p className="truncate text-xs text-accent-300">{user.role.name}</p>
    </div>
  )
}

export function StaffShell() {
  const user = useCurrentUser()
  const { hasPermission, logout } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const sections = visibleNav(STAFF_NAV, user, hasPermission)

  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed])

  useIdleTimeout(IDLE_MINUTES * 60_000, async () => {
    const target = loginPathFor(user.role.portal)
    await logout()
    toast.info('Signed out after inactivity', `For security you were signed out after ${IDLE_MINUTES} minutes without activity.`)
    navigate(target, { replace: true })
  })

  const portalLabel = user.role.portal === 'ADMIN' ? 'Administration' : 'Staff workspace'

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-raised"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden flex-col bg-navy-900 transition-[width] duration-200 lg:flex', collapsed ? 'w-[72px]' : 'w-64')}>
        <div className={cn('flex h-16 items-center gap-3 border-b border-white/10', collapsed ? 'justify-center px-0' : 'px-5')}>
          <BrandMark />
          {!collapsed && <BrandName tone="light" subtitle={portalLabel} />}
        </div>
        <NavList sections={sections} collapsed={collapsed} />
        <SidebarFooter collapsed={collapsed} />
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex h-11 items-center justify-center gap-2 border-t border-white/10 text-xs font-medium text-white/50 hover:bg-white/5 hover:text-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          {!collapsed && 'Collapse'}
        </button>
      </aside>

      {/* Mobile / tablet navigation drawer */}
      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title="Navigation"
        side="left"
        width="max-w-[300px]"
        hideHeader
        className="bg-navy-900 text-white"
      >
        <div className="flex h-full flex-col">
          <div className="pt-safe flex h-16 items-center justify-between gap-3 border-b border-white/10 px-4">
            <div className="flex min-w-0 items-center gap-3">
              <BrandMark />
              <BrandName tone="light" subtitle={portalLabel} />
            </div>
            <IconButton label="Close navigation" onClick={() => setMobileOpen(false)} className="text-white/70 hover:bg-white/10 hover:text-white">
              <X className="size-5" />
            </IconButton>
          </div>
          <NavList sections={sections} onNavigate={() => setMobileOpen(false)} />
          <SidebarFooter collapsed={false} />
        </div>
      </Drawer>

      <div className={cn('flex min-h-dvh flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <header className="pt-safe sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/75">
          <div className="flex h-16 items-center gap-2 px-3 sm:px-6">
            <IconButton label="Open navigation" onClick={() => setMobileOpen(true)} className="lg:hidden" aria-expanded={mobileOpen}>
              <Menu className="size-5" />
            </IconButton>
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <BrandMark className="size-8" />
              <span className="truncate text-sm font-semibold text-slate-900">SugarCane Connect</span>
            </div>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <NotificationBell />
              <div className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" aria-hidden="true" />
              <ProfileMenu />
            </div>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8">
          <Suspense fallback={<FullPageSpinner />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
