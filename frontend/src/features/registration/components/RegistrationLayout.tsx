import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { BrandMark, BrandName } from '@/components/layout/Brand'

/** Simple, phone-first frame for the public registration pages. */
export function RegistrationLayout({ title, subtitle, children, aside }: { title: string; subtitle?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="pt-safe border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-16 max-w-2xl items-center gap-3 px-4">
          <Link to="/farmer/login" className="flex items-center gap-3" aria-label="SugarCane Connect home">
            <BrandMark className="size-9" />
            <BrandName subtitle="Grower registration" />
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-2xl px-4 pt-6 pb-16">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        {aside}
        <div className="mt-6">{children}</div>
      </main>
    </div>
  )
}
