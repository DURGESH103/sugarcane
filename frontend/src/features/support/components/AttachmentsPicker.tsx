import { useId, useRef, useState } from 'react'
import { Camera, Paperclip, X } from 'lucide-react'
import { Button, IconButton } from '@/components/ui'
import { ACCEPTED_DOCUMENT_TYPES } from '@/features/farmers/constants'
import { UploadError, formatBytes, prepareDocument } from '@/features/farmers/upload'
import { MAX_ATTACHMENTS } from '../constants'

interface Props {
  value: File[]
  onChange: (files: File[]) => void
  disabled?: boolean
}

/** Up to three photos or PDFs. Phone photos are scaled down before upload. */
export function AttachmentsPicker({ value, onChange, disabled }: Props) {
  const id = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const full = value.length >= MAX_ATTACHMENTS

  const add = async (list: FileList | null) => {
    const picked = Array.from(list ?? []).slice(0, MAX_ATTACHMENTS - value.length)
    if (!picked.length) return
    setProblem(null)
    setBusy(true)
    try {
      const ready: File[] = []
      for (const file of picked) ready.push(await prepareDocument(file))
      onChange([...value, ...ready])
    } catch (err) {
      setProblem(err instanceof UploadError ? err.message : 'This file could not be used. Choose another one.')
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
      if (cameraInput.current) cameraInput.current.value = ''
    }
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={problem ? `${id}-error` : `${id}-hint`} className="space-y-2">
      <p id={`${id}-label`} className="text-sm font-medium text-slate-800">
        Photos or documents <span className="font-normal text-slate-500">(optional)</span>
      </p>
      <p id={`${id}-hint`} className="text-xs text-slate-500">
        Up to {MAX_ATTACHMENTS}: a photo of the slip, receipt or passbook helps the office check faster.
      </p>
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <Paperclip className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="text-xs text-slate-500">{formatBytes(file.size)}</span>
              <IconButton label={`Remove ${file.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))} disabled={disabled}>
                <X className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={<Camera className="size-4" />}
            onClick={() => cameraInput.current?.click()}
            disabled={disabled || busy}
          >
            Take photo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={<Paperclip className="size-4" />}
            onClick={() => fileInput.current?.click()}
            loading={busy}
            disabled={disabled}
          >
            Attach file
          </Button>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={ACCEPTED_DOCUMENT_TYPES}
        className="sr-only"
        tabIndex={-1}
        aria-label="Attach photos or PDFs"
        onChange={(e) => void add(e.target.files)}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void add(e.target.files)}
      />
      {problem && (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-700">
          {problem}
        </p>
      )}
    </div>
  )
}
