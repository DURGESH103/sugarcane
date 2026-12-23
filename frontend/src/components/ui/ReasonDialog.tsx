import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { ApiError } from '@/lib/api'
import { Button } from './Button'
import { Modal } from './Dialog'
import { FormField } from './FormField'
import { Textarea } from './Input'
import { Alert } from './States'
import { describedBy } from './aria'

const required = z.object({ text: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500, 'Use at most 500 characters') })
const optional = z.object({ text: z.string().trim().max(500, 'Use at most 500 characters') })

interface ReasonDialogProps {
  open: boolean
  onClose: () => void
  title: string
  /** What happens when confirmed. */
  description?: ReactNode
  label?: string
  hint?: string
  /** A reason of at least 5 characters is needed (rejections, cancellations…). */
  requireText?: boolean
  confirmLabel: string
  tone?: 'primary' | 'danger'
  children?: ReactNode
  onConfirm: (text: string) => Promise<unknown>
}

/** Confirmation with a reason or remarks box, used for status changes that are recorded in a history. */
export function ReasonDialog(props: ReasonDialogProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title={props.title} size="sm">
      {props.open && <ReasonForm {...props} />}
    </Modal>
  )
}

function ReasonForm({ onClose, description, label, hint, requireText, confirmLabel, tone = 'primary', children, onConfirm }: ReasonDialogProps) {
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<{ text: string }>({ resolver: zodResolver(requireText ? required : optional), defaultValues: { text: '' } })
  const error = form.formState.errors.text?.message
  const fieldLabel = label ?? (requireText ? 'Reason' : 'Remarks')

  const submit = form.handleSubmit(async ({ text }) => {
    setFormError(null)
    try {
      await onConfirm(text.trim())
      onClose()
    } catch (err) {
      const apiError = ApiError.from(err)
      const fieldMessage = apiError.fields.reason?.[0] ?? apiError.fields.remarks?.[0]
      if (fieldMessage) form.setError('text', { type: 'server', message: fieldMessage })
      else setFormError(apiError.message)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {description && <div className="text-sm text-slate-600">{description}</div>}
      {children}
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="reason-text" label={fieldLabel} error={error} hint={hint ?? (requireText ? undefined : 'Optional.')} required={requireText}>
        <Textarea
          id="reason-text"
          rows={3}
          data-autofocus
          invalid={!!error}
          aria-describedby={describedBy('reason-text', !!error, !!hint || !requireText)}
          {...form.register('text')}
        />
      </FormField>
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose} disabled={form.formState.isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant={tone === 'danger' ? 'danger' : 'primary'} loading={form.formState.isSubmitting}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  )
}
