import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, Button, FormField, Modal, Textarea, describedBy, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { useDecision, type Decision } from '../api'
import { reasonSchema, remarkSchema } from '../schemas'
import type { FarmerDetail } from '../types'

const COPY: Record<Decision, { title: string; confirm: string; field: string; hint: string; tone: 'primary' | 'danger'; done: string }> = {
  verify: {
    title: 'Verify registration',
    confirm: 'Verify',
    field: 'Remarks',
    hint: 'Optional. Visible to staff only.',
    tone: 'primary',
    done: 'Registration verified',
  },
  approve: {
    title: 'Approve farmer',
    confirm: 'Approve',
    field: 'Remarks',
    hint: 'Optional. Visible to staff only.',
    tone: 'primary',
    done: 'Farmer approved',
  },
  reject: {
    title: 'Reject registration',
    confirm: 'Reject',
    field: 'Reason',
    hint: 'Sent to the farmer by SMS. Say what they need to do.',
    tone: 'danger',
    done: 'Registration rejected',
  },
  suspend: {
    title: 'Suspend farmer',
    confirm: 'Suspend',
    field: 'Reason',
    hint: 'Recorded in the farmer’s history.',
    tone: 'danger',
    done: 'Farmer suspended',
  },
  reactivate: {
    title: 'Reactivate farmer',
    confirm: 'Reactivate',
    field: 'Remarks',
    hint: 'Optional. Visible to staff only.',
    tone: 'primary',
    done: 'Farmer reactivated',
  },
}

const EXPLANATION: Record<Decision, (f: FarmerDetail) => string> = {
  verify: () => 'The documents, bank details and duplicate check are complete. The registration moves to the approver.',
  approve: (f) => `${f.full_name} gets a permanent Farmer ID and can sign in to the farmer portal with ${f.mobile}. An SMS is sent to confirm the approval.`,
  reject: (f) => `${f.full_name}'s registration is closed. They can register again with the same mobile number.`,
  suspend: (f) => `${f.full_name} is signed out everywhere and cannot sign in until reactivated. Records are kept.`,
  reactivate: (f) => `${f.full_name} can sign in to the farmer portal again.`,
}

export function DecisionDialog({ farmer, decision, onClose }: { farmer: FarmerDetail; decision: Decision | null; onClose: () => void }) {
  return (
    <Modal open={!!decision} onClose={onClose} title={decision ? COPY[decision].title : ''} size="sm">
      {decision && <DecisionForm key={decision} farmer={farmer} decision={decision} onClose={onClose} />}
    </Modal>
  )
}

function DecisionForm({ farmer, decision, onClose }: { farmer: FarmerDetail; decision: Decision; onClose: () => void }) {
  const toast = useToast()
  const mutation = useDecision(farmer.id)
  const [formError, setFormError] = useState<string | null>(null)
  const copy = COPY[decision]
  const needsReason = decision === 'reject' || decision === 'suspend'
  const form = useForm<{ text: string }>({ resolver: zodResolver(needsReason ? reasonSchema : remarkSchema), defaultValues: { text: '' } })
  const error = form.formState.errors.text?.message

  const onSubmit = form.handleSubmit(async ({ text }) => {
    setFormError(null)
    try {
      const saved = await mutation.mutateAsync({ decision, text })
      toast.success(copy.done, decision === 'approve' && saved.farmer_code ? `Farmer ID ${saved.farmer_code}` : undefined)
      onClose()
    } catch (err) {
      const apiError = ApiError.from(err)
      setFormError(apiError.fields.requirements ? `${apiError.message}` : apiError.message)
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label={copy.title}>
      <p className="text-sm text-slate-600">{EXPLANATION[decision](farmer)}</p>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="decision-text" label={copy.field} error={error} hint={copy.hint} required={needsReason}>
        <Textarea
          id="decision-text"
          rows={3}
          maxLength={500}
          invalid={!!error}
          aria-describedby={describedBy('decision-text', !!error, true)}
          data-autofocus
          {...form.register('text')}
        />
      </FormField>
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose} disabled={form.formState.isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant={copy.tone === 'danger' ? 'danger' : 'primary'} loading={form.formState.isSubmitting}>
          {copy.confirm}
        </Button>
      </div>
    </form>
  )
}
