import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Wand2 } from 'lucide-react'
import { Alert, Button, Checkbox, DialogFooter, FormField, Modal, PasswordInput, describedBy, useToast } from '@/components/ui'
import { applyServerErrors } from '@/lib/forms'
import { useSetPassword } from '../api'
import { generateTempPassword } from '../roles'
import { setPasswordSchema } from '../schemas'
import type { UserListItem } from '../types'

export function SetPasswordModal({ user, onClose }: { user: UserListItem | null; onClose: () => void }) {
  return (
    <Modal
      open={!!user}
      onClose={onClose}
      title="Set a temporary password"
      description={user ? `For ${user.full_name} (@${user.username}). Their current sessions will end.` : undefined}
    >
      {/* Mounted only while open, so every opening starts with a clean form. */}
      {user && <SetPasswordForm user={user} onDone={onClose} />}
    </Modal>
  )
}

function SetPasswordForm({ user, onDone }: { user: UserListItem; onDone: () => void }) {
  const toast = useToast()
  const mutation = useSetPassword()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(setPasswordSchema), defaultValues: { password: '', require_change: true } })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await mutation.mutateAsync({ id: user.id, ...values })
      toast.success('Temporary password set', `${user.full_name} was signed out of all devices.`)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['password', 'require_change']))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField
        id="temp_password"
        label="New password"
        error={errors.password?.message}
        required
        labelAction={
          <button
            type="button"
            className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
            onClick={() => setValue('password', generateTempPassword(), { shouldValidate: true })}
          >
            <Wand2 className="size-3.5" aria-hidden="true" /> Generate
          </button>
        }
      >
        <PasswordInput
          id="temp_password"
          autoComplete="new-password"
          invalid={!!errors.password}
          aria-describedby={describedBy('temp_password', !!errors.password)}
          {...register('password')}
        />
      </FormField>
      <Checkbox id="require_change" label="Require a password change at next sign-in" {...register('require_change')} />
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          Set password
        </Button>
      </DialogFooter>
    </form>
  )
}
