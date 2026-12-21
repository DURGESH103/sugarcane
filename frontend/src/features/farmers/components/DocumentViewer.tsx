import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Button, ErrorState, Modal, Spinner } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { fetchDocumentBlob, saveBlob } from '../api'

interface Props {
  /** API path of the file, or null when closed. */
  url: string | null
  title: string
  fileName?: string
  onClose: () => void
  footer?: React.ReactNode
  children?: React.ReactNode
}

/** Opens a private document: fetched with the access token and shown from a temporary object URL. */
export function DocumentViewer({ url, title, fileName, onClose, footer, children }: Props) {
  const [attempt, setAttempt] = useState(0)
  const key = url ? `${url}#${attempt}` : null
  const [loaded, setLoaded] = useState<{ key: string; blob: Blob; href: string } | { key: string; error: string } | null>(null)

  useEffect(() => {
    if (!url || !key) return
    let cancelled = false
    let href: string | null = null
    fetchDocumentBlob(url)
      .then((blob) => {
        if (cancelled) return
        href = URL.createObjectURL(blob)
        setLoaded({ key, blob, href })
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoaded({ key, error: ApiError.from(error).message })
      })
    return () => {
      cancelled = true
      if (href) URL.revokeObjectURL(href)
      setLoaded(null) // reopening the same document must not reuse the revoked URL
    }
  }, [url, key])

  // Results for an earlier document (or attempt) count as still loading.
  const state = loaded && loaded.key === key ? loaded : null
  const ready = state && 'blob' in state ? state : null
  return (
    <Modal open={!!url} onClose={onClose} title={title} size="lg" footer={footer}>
      <div className="space-y-4">
        <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
          {!state ? (
            <Spinner label="Loading document" />
          ) : 'error' in state ? (
            <ErrorState title="Could not open the document" message={state.error} onRetry={() => setAttempt((n) => n + 1)} />
          ) : ready!.blob.type === 'application/pdf' ? (
            <iframe title={title} src={ready!.href} className="h-[65dvh] w-full bg-white" />
          ) : (
            <img src={ready!.href} alt={title} className="max-h-[65dvh] w-auto object-contain" />
          )}
        </div>
        {ready && (
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" icon={<Download className="size-4" />} onClick={() => saveBlob(ready.blob, fileName ?? 'document')}>
              Download
            </Button>
          </div>
        )}
        {children}
      </div>
    </Modal>
  )
}
