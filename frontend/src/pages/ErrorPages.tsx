import type { ReactNode } from 'react'
import { ArrowLeft, Compass, ShieldX } from 'lucide-react'
import { useNavigate } from 'react-router'
import { BrandMark } from '@/components/layout/Brand'
import { Button } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { homePathFor } from '@/features/auth/portal'

function ErrorLayout({ code, icon, title, message, children }: { code: string; icon: ReactNode; title: string; message: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-5 py-12 text-center">
      <BrandMark className="mb-10 size-10" />
      <span className="flex size-16 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card" aria-hidden="true">
        {icon}
      </span>
      <p className="mt-6 text-sm font-semibold tracking-wider text-brand-700">{code}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-2 max-w-md text-slate-500">{message}</p>
      <div className="mt-8 flex flex-col gap-2 sm:flex-row">{children}</div>
    </main>
  )
}

function useHome() {
  const { user } = useAuth()
  return user ? homePathFor(user) : '/login'
}

export function UnauthorizedPage() {
  const navigate = useNavigate()
  const home = useHome()
  return (
    <ErrorLayout
      code="403 · ACCESS DENIED"
      icon={<ShieldX className="size-8" />}
      title="You don't have access to this page"
      message="Your role does not include permission for this area. If you need access, ask the factory administrator."
    >
      <Button variant="outline" icon={<ArrowLeft className="size-4" />} onClick={() => navigate(-1)}>
        Go back
      </Button>
      <Button onClick={() => navigate(home, { replace: true })}>Go to my dashboard</Button>
    </ErrorLayout>
  )
}

export function NotFoundPage() {
  const navigate = useNavigate()
  const home = useHome()
  return (
    <ErrorLayout
      code="404 · NOT FOUND"
      icon={<Compass className="size-8" />}
      title="We couldn't find that page"
      message="The link may be outdated or the page may have moved."
    >
      <Button variant="outline" icon={<ArrowLeft className="size-4" />} onClick={() => navigate(-1)}>
        Go back
      </Button>
      <Button onClick={() => navigate(home, { replace: true })}>Go to home</Button>
    </ErrorLayout>
  )
}
