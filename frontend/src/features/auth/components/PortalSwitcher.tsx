import { Link } from 'react-router'
import { cn } from '@/lib/cn'
import type { LoginPortal } from '../types'

const portals: { key: LoginPortal; label: string; to: string }[] = [
  { key: 'staff', label: 'Staff', to: '/login' },
  { key: 'farmer', label: 'Farmer', to: '/farmer/login' },
  { key: 'admin', label: 'Admin', to: '/admin/login' },
]

export function PortalSwitcher({ active }: { active: LoginPortal }) {
  return (
    <nav aria-label="Choose sign-in type" className="mb-6 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
      {portals.map((p) => (
        <Link
          key={p.key}
          to={p.to}
          aria-current={p.key === active ? 'page' : undefined}
          className={cn(
            'flex h-10 items-center justify-center rounded-lg text-sm font-medium transition-colors',
            p.key === active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
          )}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  )
}
