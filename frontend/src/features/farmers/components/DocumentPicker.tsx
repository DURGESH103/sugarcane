import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Camera, FileText, Upload, X } from 'lucide-react'
import { Button, IconButton, Spinner } from '@/components/ui'
import { cn } from '@/lib/cn'
import { ACCEPTED_DOCUMENT_TYPES } from '../constants'
import { UploadError, formatBytes, prepareDocument } from '../upload'

interface Props {
  label: string
  hint?: string
  required?: boolean
  value: File | null
  onChange: (file: File | null) => void
  error?: string
  /** Offer the camera button (phones open the rear camera directly). */
  camera?: boolean
  disabled?: boolean
}

/** Pick a document from files or take a photo; large photos are scaled down before upload. */
export function DocumentPicker({ label, hint, required, value, onChange, error, camera = true, disabled }: Props) {
  const id = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // Object URL for the image preview, released when the file changes or the picker unmounts.
  const preview = useMemo(() => (value && value.type.startsWith('image/') ? URL.createObjectURL(value) : null), [value])
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  const pick = async (list: FileList | null) => {
    const file = list?.[0]
    if (!file) return
    setProblem(null)
    setBusy(true)
    try {
      onChange(await prepareDocument(file))
    } catch (err) {
      setProblem(err instanceof UploadError ? err.message : 'This file could not be used. Choose another one.')
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
      if (cameraInput.current) cameraInput.current.value = ''
    }
  }

  const message = problem ?? error
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={message ? `${id}-error` : hint ? `${id}-hint` : undefined}
      className={cn('rounded-xl border p-4', message ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-white')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p id={`${id}-label`} className="text-sm font-medium text-slate-800">
            {label}
            {required ? (
              <span className="ml-0.5 text-red-600" aria-hidden="true">
                *
              </span>
            ) : (
              <span className="ml-1.5 text-xs font-normal text-slate-500">(optional)</span>
            )}
          </p>
          {hint && (
            <p id={`${id}-hint`} className="mt-0.5 text-xs text-slate-500">
              {hint}
            </p>
          )}
        </div>
      </div>

      {value ? (
        <div className="mt-3 flex items-center gap-3 rounded-lg bg-slate-50 p-2.5">
          {preview ? (
            <img src={preview} alt={`Preview of ${label}`} className="size-14 shrink-0 rounded-md object-cover ring-1 ring-slate-200" />
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-white text-slate-500 ring-1 ring-slate-200" aria-hidden="true">
              <FileText className="size-6" />
            </span>
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium text-slate-800">{value.name}</p>
            <p className="text-xs text-slate-500">{formatBytes(value.size)}</p>
          </div>
          <IconButton label={`Remove ${label}`} onClick={() => onChange(null)} disabled={disabled}>
            <X className="size-4.5" />
          </IconButton>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {camera && (
            <Button
              variant="secondary"
              icon={busy ? <Spinner className="size-4" /> : <Camera className="size-4" />}
              disabled={busy || disabled}
              onClick={() => cameraInput.current?.click()}
            >
              Take photo
            </Button>
          )}
          <Button
            variant="outline"
            className={cn(!camera && 'col-span-2')}
            icon={busy && !camera ? <Spinner className="size-4" /> : <Upload className="size-4" />}
            disabled={busy || disabled}
            onClick={() => fileInput.current?.click()}
          >
            Choose file
          </Button>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED_DOCUMENT_TYPES}
        className="sr-only"
        tabIndex={-1}
        aria-label={`${label}: choose file`}
        onChange={(e) => void pick(e.target.files)}
      />
      {camera && (
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-label={`${label}: take photo`}
          onChange={(e) => void pick(e.target.files)}
        />
      )}
      {message && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-red-600">
          {message}
        </p>
      )}
    </div>
  )
}
