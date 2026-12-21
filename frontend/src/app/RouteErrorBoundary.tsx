import { AlertTriangle } from 'lucide-react'
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '@/components/ui'
import { NotFoundPage } from '@/pages/ErrorPages'

/** Last-resort screen for rendering errors so users never see a blank page. */
export function RouteErrorBoundary() {
  const error = useRouteError()
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />
  console.error(error)
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-5 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600" aria-hidden="true">
        <AlertTriangle className="size-7" />
      </span>
      <h1 className="mt-5 text-xl font-semibold text-slate-900">Something went wrong</h1>
      <p className="mt-2 max-w-md text-slate-500">An unexpected error occurred while showing this page. Reloading usually fixes it.</p>
      <Button className="mt-6" onClick={() => window.location.reload()}>
        Reload page
      </Button>
    </main>
  )
}
