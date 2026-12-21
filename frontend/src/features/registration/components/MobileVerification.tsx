import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, Button, FormField, Input, MobileInput, describedBy } from '@/components/ui'
import { farmerOtpRequestSchema, farmerOtpVerifySchema } from '@/features/auth/schemas'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { useCountdown } from '@/lib/useCountdown'
import { registrationApi } from '../api'
import type { RegistrationVerified } from '../types'

/** Step 1 of registration (and of the status check): prove the mobile number with an SMS code. */
export function MobileVerification({
  onVerified,
  initialMobile,
  intro,
}: {
  onVerified: (mobile: string, result: RegistrationVerified) => void
  initialMobile?: string
  intro?: string
}) {
  const [mobile, setMobile] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const { remaining, start } = useCountdown()
  const requestForm = useForm({ resolver: zodResolver(farmerOtpRequestSchema), defaultValues: { mobile: initialMobile ?? '' } })
  const verifyForm = useForm({ resolver: zodResolver(farmerOtpVerifySchema), defaultValues: { code: '' } })

  const send = async (number: string) => {
    setFormError(null)
    try {
      const issued = await registrationApi.requestCode(number)
      setMobile(number)
      setNotice(`A 6-digit code was sent by SMS to ${number}. It is valid for ${Math.round(issued.expires_in / 60)} minutes.`)
      start(issued.resend_after)
    } catch (error) {
      const apiError = ApiError.from(error)
      if (apiError.code === 'otp_cooldown') start(Number(apiError.fields.retry_after?.[0] ?? 60))
      setFormError(apiError.message)
    }
  }

  const onRequest = requestForm.handleSubmit(({ mobile: number }) => send(number))
  const onVerify = verifyForm.handleSubmit(async ({ code }) => {
    if (!mobile) return
    setFormError(null)
    try {
      onVerified(mobile, await registrationApi.verifyCode(mobile, code))
    } catch (error) {
      setFormError(applyServerErrors(error, verifyForm.setError, ['code']))
    }
  })

  if (!mobile) {
    const { errors, isSubmitting } = requestForm.formState
    return (
      <form onSubmit={onRequest} noValidate className="space-y-5" aria-label="Verify your mobile number">
        {intro && <p className="text-sm text-slate-600">{intro}</p>}
        {formError && <Alert tone="danger">{formError}</Alert>}
        <FormField id="reg-mobile" label="Mobile number" error={errors.mobile?.message} hint="We will send a 6-digit code to this number." required>
          <MobileInput
            id="reg-mobile"
            invalid={!!errors.mobile}
            aria-describedby={describedBy('reg-mobile', !!errors.mobile, true)}
            {...requestForm.register('mobile')}
          />
        </FormField>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Send code
        </Button>
      </form>
    )
  }

  const { errors, isSubmitting } = verifyForm.formState
  return (
    <form onSubmit={onVerify} noValidate className="space-y-5" aria-label="Enter the SMS code">
      {notice && <Alert tone="info">{notice}</Alert>}
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="reg-code" label="Verification code" error={errors.code?.message} required>
        <Input
          id="reg-code"
          inputSize="lg"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="••••••"
          className="text-center font-mono text-xl tracking-[0.5em]"
          invalid={!!errors.code}
          aria-describedby={describedBy('reg-code', !!errors.code)}
          {...verifyForm.register('code')}
        />
      </FormField>
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Verify
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          className="font-medium text-slate-600 hover:text-slate-900"
          onClick={() => {
            setMobile(null)
            setNotice(null)
            setFormError(null)
            verifyForm.reset()
          }}
        >
          Change number
        </button>
        <button
          type="button"
          className="font-medium text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
          disabled={remaining > 0}
          onClick={() => send(mobile)}
        >
          {remaining > 0 ? `Resend in ${remaining}s` : 'Resend code'}
        </button>
      </div>
    </form>
  )
}
