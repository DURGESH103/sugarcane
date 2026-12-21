import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { KeyRound, MessageSquareText, UserRound } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, FormField, Input, MobileInput, PasswordInput, describedBy } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { applyServerErrors } from '@/lib/forms'
import { useCountdown } from '@/lib/useCountdown'
import { authApi } from '../api'
import { useAuth } from '../AuthProvider'
import { PortalSwitcher } from '../components/PortalSwitcher'
import { postLoginPath } from '../portal'
import { farmerOtpRequestSchema, farmerOtpVerifySchema, farmerPasswordLoginSchema, staffLoginSchema } from '../schemas'
import type { LoginPortal, Me } from '../types'

const copy: Record<LoginPortal, { title: string; subtitle: string }> = {
  staff: { title: 'Staff sign in', subtitle: 'For registration, weighbridge and accounts staff.' },
  admin: { title: 'Administrator sign in', subtitle: 'For the Super Admin and factory management.' },
  farmer: { title: 'Farmer sign in', subtitle: 'Use the mobile number registered with the factory.' },
}

function useAfterLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  return (user: Me) => navigate(postLoginPath(user, from), { replace: true })
}

function SessionEndedNotice() {
  const { endedReason } = useAuth()
  if (endedReason !== 'expired') return null
  return (
    <Alert tone="warning" className="mb-5" title="Your session has ended">
      Please sign in again to continue.
    </Alert>
  )
}

export function LoginPage({ portal }: { portal: LoginPortal }) {
  const { title, subtitle } = copy[portal]
  return (
    <AuthLayout
      title={title}
      subtitle={subtitle}
      footer={
        portal === 'farmer' ? (
          <div className="space-y-2">
            <p>
              Not registered yet?{' '}
              <Link to="/register" className="font-medium text-brand-700 hover:underline">
                Register as a grower
              </Link>
            </p>
            <p>
              Already applied?{' '}
              <Link to="/register/status" className="font-medium text-brand-700 hover:underline">
                Check your application
              </Link>
            </p>
          </div>
        ) : (
          <p>Accounts are created by the factory administrator. Contact them if you need access.</p>
        )
      }
    >
      <PortalSwitcher active={portal} />
      <SessionEndedNotice />
      {portal === 'farmer' ? <FarmerLogin /> : <StaffLoginForm portal={portal} />}
    </AuthLayout>
  )
}

function StaffLoginForm({ portal }: { portal: 'staff' | 'admin' }) {
  const { login } = useAuth()
  const afterLogin = useAfterLogin()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(staffLoginSchema), defaultValues: { identifier: '', password: '' } })

  const onSubmit = handleSubmit(async ({ identifier, password }) => {
    setFormError(null)
    try {
      afterLogin(await login(portal, identifier, password))
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['identifier', 'password']))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={copy[portal].title}>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="identifier" label="Username or email" error={errors.identifier?.message} required>
        <Input
          id="identifier"
          inputSize="lg"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          leading={<UserRound className="size-4.5" />}
          invalid={!!errors.identifier}
          aria-describedby={describedBy('identifier', !!errors.identifier)}
          {...register('identifier')}
        />
      </FormField>
      <FormField
        id="password"
        label="Password"
        error={errors.password?.message}
        required
        labelAction={
          <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">
            Forgot password?
          </Link>
        }
      >
        <PasswordInput
          id="password"
          inputSize="lg"
          autoComplete="current-password"
          invalid={!!errors.password}
          aria-describedby={describedBy('password', !!errors.password)}
          {...register('password')}
        />
      </FormField>
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Sign in
      </Button>
    </form>
  )
}

function FarmerLogin() {
  const [method, setMethod] = useState<'password' | 'otp'>('password')
  return (
    <div>
      <div role="radiogroup" aria-label="Sign-in method" className="mb-6 grid grid-cols-2 gap-2">
        {(
          [
            { key: 'password', label: 'Password', icon: KeyRound },
            { key: 'otp', label: 'SMS code', icon: MessageSquareText },
          ] as const
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={method === m.key}
            onClick={() => setMethod(m.key)}
            className={cn(
              'flex h-12 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors',
              method === m.key ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600' : 'border-slate-200 text-slate-600 hover:bg-slate-50',
            )}
          >
            <m.icon className="size-4.5" aria-hidden="true" />
            {m.label}
          </button>
        ))}
      </div>
      {method === 'password' ? <FarmerPasswordForm /> : <FarmerOtpForm />}
    </div>
  )
}

function FarmerPasswordForm() {
  const { login } = useAuth()
  const afterLogin = useAfterLogin()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(farmerPasswordLoginSchema), defaultValues: { mobile: '', password: '' } })

  const onSubmit = handleSubmit(async ({ mobile, password }) => {
    setFormError(null)
    try {
      afterLogin(await login('farmer', mobile, password))
    } catch (error) {
      const message = applyServerErrors(error, setError, ['password'])
      setFormError(message && ApiError.from(error).code === 'invalid_credentials' ? 'The mobile number or password you entered is incorrect.' : message)
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Farmer sign in with password">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="mobile" label="Mobile number" error={errors.mobile?.message} required>
        <MobileInput id="mobile" invalid={!!errors.mobile} aria-describedby={describedBy('mobile', !!errors.mobile)} {...register('mobile')} />
      </FormField>
      <FormField
        id="password"
        label="Password"
        error={errors.password?.message}
        required
        labelAction={
          <Link to="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">
            Forgot password?
          </Link>
        }
      >
        <PasswordInput
          id="password"
          inputSize="lg"
          autoComplete="current-password"
          invalid={!!errors.password}
          aria-describedby={describedBy('password', !!errors.password)}
          {...register('password')}
        />
      </FormField>
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Sign in
      </Button>
    </form>
  )
}

function FarmerOtpForm() {
  const { loginWithOtp } = useAuth()
  const afterLogin = useAfterLogin()
  const [mobile, setMobile] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const { remaining, start } = useCountdown()

  const requestForm = useForm({ resolver: zodResolver(farmerOtpRequestSchema), defaultValues: { mobile: '' } })
  const verifyForm = useForm({ resolver: zodResolver(farmerOtpVerifySchema), defaultValues: { code: '' } })

  const send = async (number: string) => {
    setFormError(null)
    try {
      const issued = await authApi.requestOtp(number)
      setMobile(number)
      setNotice(`If ${number} is registered, a 6-digit code has been sent by SMS. It is valid for ${Math.round(issued.expires_in / 60)} minutes.`)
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
      afterLogin(await loginWithOtp(mobile, code))
    } catch (error) {
      setFormError(applyServerErrors(error, verifyForm.setError, ['code']))
    }
  })

  if (!mobile) {
    const { errors, isSubmitting } = requestForm.formState
    return (
      <form onSubmit={onRequest} noValidate className="space-y-5" aria-label="Request an SMS sign-in code">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <FormField id="otp-mobile" label="Mobile number" error={errors.mobile?.message} hint="We will send a 6-digit code to this number." required>
          <MobileInput
            id="otp-mobile"
            invalid={!!errors.mobile}
            aria-describedby={describedBy('otp-mobile', !!errors.mobile, true)}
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
    <form onSubmit={onVerify} noValidate className="space-y-5" aria-label="Enter your SMS sign-in code">
      {notice && <Alert tone="info">{notice}</Alert>}
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="otp-code" label="Verification code" error={errors.code?.message} required>
        <Input
          id="otp-code"
          inputSize="lg"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="••••••"
          className="text-center font-mono text-xl tracking-[0.5em]"
          invalid={!!errors.code}
          aria-describedby={describedBy('otp-code', !!errors.code)}
          {...verifyForm.register('code')}
        />
      </FormField>
      <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
        Verify and sign in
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
