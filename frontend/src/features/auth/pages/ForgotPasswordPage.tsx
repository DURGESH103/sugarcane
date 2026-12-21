import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, FormField, Input, describedBy } from '@/components/ui'
import { applyServerErrors } from '@/lib/forms'
import { authApi } from '../api'
import { forgotPasswordSchema } from '../schemas'

export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { identifier: '' } })

  const onSubmit = handleSubmit(async ({ identifier }) => {
    setFormError(null)
    try {
      const issued = await authApi.forgotPassword(identifier)
      navigate('/reset-password', { state: { identifier, resendAfter: issued.resend_after, sent: true } })
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['identifier']))
    }
  })

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter your username, email or registered mobile number. We will send you a 6-digit code."
      footer={
        <Link to="/login" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <FormField id="identifier" label="Username, email or mobile number" error={errors.identifier?.message} required>
          <Input
            id="identifier"
            inputSize="lg"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            invalid={!!errors.identifier}
            aria-describedby={describedBy('identifier', !!errors.identifier)}
            {...register('identifier')}
          />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Send reset code
        </Button>
        <p className="text-sm text-slate-500">
          Already have a code?{' '}
          <Link to="/reset-password" className="font-medium text-brand-700 hover:underline">
            Enter it here
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
