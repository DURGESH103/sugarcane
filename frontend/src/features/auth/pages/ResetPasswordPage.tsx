import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { ArrowLeft, CircleCheck } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, FormField, Input, PasswordInput, describedBy } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { useCountdown } from '@/lib/useCountdown'
import { authApi } from '../api'
import { resetPasswordSchema, type ResetPasswordValues } from '../schemas'

const FIELDS = ['identifier', 'code', 'new_password', 'confirm_password'] as const

export function ResetPasswordPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const state = (location.state ?? {}) as { identifier?: string; resendAfter?: number; sent?: boolean }
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(state.sent ? 'If the details match an account, a 6-digit code has been sent by SMS or email.' : null)
  const { remaining, start } = useCountdown()

  useEffect(() => {
    if (state.resendAfter) start(state.resendAfter)
  }, [state.resendAfter, start])

  const {
    register,
    handleSubmit,
    setError,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { identifier: state.identifier ?? '', code: '', new_password: '', confirm_password: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await authApi.resetPassword(values.identifier, values.code, values.new_password)
      setDone(true)
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  const resend = async () => {
    if (!(await trigger('identifier'))) return
    setFormError(null)
    try {
      const issued = await authApi.forgotPassword(getValues('identifier'))
      setNotice('A new code has been sent if the details match an account.')
      start(issued.resend_after)
    } catch (error) {
      const apiError = ApiError.from(error)
      if (apiError.code === 'otp_cooldown') start(Number(apiError.fields.retry_after?.[0] ?? 60))
      setFormError(apiError.message)
    }
  }

  if (done) {
    return (
      <AuthLayout title="Password updated">
        <div className="space-y-6">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>Your password has been reset and all devices were signed out. Sign in again with your new password.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="lg" onClick={() => navigate('/login')}>
              Staff sign in
            </Button>
            <Button size="lg" variant="outline" onClick={() => navigate('/farmer/login')}>
              Farmer sign in
            </Button>
          </div>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Enter the 6-digit code you received and set a new password."
      footer={
        <Link to="/login" className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {notice && <Alert tone="info">{notice}</Alert>}
        {formError && <Alert tone="danger">{formError}</Alert>}
        <FormField id="identifier" label="Username, email or mobile number" error={errors.identifier?.message} required>
          <Input
            id="identifier"
            inputSize="lg"
            autoComplete="username"
            autoCapitalize="none"
            invalid={!!errors.identifier}
            aria-describedby={describedBy('identifier', !!errors.identifier)}
            {...register('identifier')}
          />
        </FormField>
        <FormField
          id="code"
          label="Verification code"
          error={errors.code?.message}
          required
          labelAction={
            <button
              type="button"
              onClick={resend}
              disabled={remaining > 0}
              className="text-sm font-medium text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
            >
              {remaining > 0 ? `Resend in ${remaining}s` : 'Send a new code'}
            </button>
          }
        >
          <Input
            id="code"
            inputSize="lg"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            className="font-mono tracking-[0.4em]"
            invalid={!!errors.code}
            aria-describedby={describedBy('code', !!errors.code)}
            {...register('code')}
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
            inputSize="lg"
            autoComplete="new-password"
            invalid={!!errors.new_password}
            aria-describedby={describedBy('new_password', !!errors.new_password, true)}
            {...register('new_password')}
          />
        </FormField>
        <FormField id="confirm_password" label="Confirm new password" error={errors.confirm_password?.message} required>
          <PasswordInput
            id="confirm_password"
            inputSize="lg"
            autoComplete="new-password"
            invalid={!!errors.confirm_password}
            aria-describedby={describedBy('confirm_password', !!errors.confirm_password)}
            {...register('confirm_password')}
          />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Reset password
        </Button>
      </form>
    </AuthLayout>
  )
}
