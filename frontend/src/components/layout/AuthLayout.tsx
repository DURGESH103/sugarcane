import type { ReactNode } from 'react'
import { ShieldCheck, Smartphone, Sprout } from 'lucide-react'
import { BrandMark, BrandName } from './Brand'

const highlights = [
  { icon: Sprout, title: 'Farmers, land and crops', text: 'One record for every grower, season after season.' },
  { icon: Smartphone, title: 'Works on any device', text: 'Built for the office, the weighbridge and the field.' },
  { icon: ShieldCheck, title: 'Secure by design', text: 'Role-based access and a complete audit trail.' },
]

/** Split-screen sign-in layout: brand panel on large screens, compact header on phones. */
export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-navy-900 p-10 text-white lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '22px 22px' }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-brand-600/25 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <BrandMark className="size-10" />
          <BrandName tone="light" subtitle="Sugar factory operations" />
        </div>
        <div className="relative">
          <h2 className="max-w-sm text-3xl leading-tight font-semibold tracking-tight">Connecting the factory with every cane grower.</h2>
          <ul className="mt-10 space-y-6">
            {highlights.map((h) => (
              <li key={h.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-accent-300" aria-hidden="true">
                  <h.icon className="size-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{h.title}</span>
                  <span className="block text-sm text-white/60">{h.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/40">© {new Date().getFullYear()} SugarCane Connect</p>
      </aside>

      <main className="flex flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] lg:hidden">
          <BrandMark />
          <BrandName subtitle="Sugar factory operations" />
        </div>
        <div className="flex flex-1 items-start justify-center px-5 py-8 sm:items-center sm:py-12">
          <div className="w-full max-w-[420px]">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>}
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 border-t border-slate-100 pt-6 text-sm text-slate-500">{footer}</div>}
          </div>
        </div>
      </main>
    </div>
  )
}
