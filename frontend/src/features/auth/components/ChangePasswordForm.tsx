import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, Button, FormField, PasswordInput, describedBy } from '@/components/ui'
import { applyServerErrors } from '@/lib/forms'
import { authApi } from '../api'
import { useAuth } from '../AuthProvider'
import { changePasswordSchema, type ChangePasswordValues } from '../schemas'
import type { Me } from '../types'

const FIELDS = ['current_password', 'new_password', 'confirm_password'] as const

export function ChangePasswordForm({ onChanged, submitLabel = 'Update password' }: { onChanged?: (user: Me) => void; submitLabel?: string }) {
  const { applySession } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { current_password: '', new_password: '', confirm_password: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const session = await authApi.changePassword(values.current_password, values.new_password)
      applySession(session)
      reset()
      onChanged?.(session.user)
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="current_password" label="Current password" error={errors.current_password?.message} required>
        <PasswordInput
          id="current_password"
          autoComplete="current-password"
          invalid={!!errors.current_password}
          aria-describedby={describedBy('current_password', !!errors.current_password)}
          {...register('current_password')}
        />
      </FormField>
      <FormField
        id="new_password"
        label="New password"
        error={errors.new_password?.message}
        hint="At least 8 characters, including a letter and a number."
        required
      >
        <PasswordInput
          id="new_password"
          autoComplete="new-password"
          invalid={!!errors.new_password}
          aria-describedby={describedBy('new_password', !!errors.new_password, true)}
          {...register('new_password')}
        />
      </FormField>
      <FormField id="confirm_password" label="Confirm new password" error={errors.confirm_password?.message} required>
        <PasswordInput
          id="confirm_password"
          autoComplete="new-password"
          invalid={!!errors.confirm_password}
          aria-describedby={describedBy('confirm_password', !!errors.confirm_password)}
          {...register('confirm_password')}
        />
      </FormField>
      <Button type="submit" loading={isSubmitting}>
        {submitLabel}
      </Button>
    </form>
  )
}
