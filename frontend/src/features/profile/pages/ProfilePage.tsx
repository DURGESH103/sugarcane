import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useLocation } from 'react-router'
import { z } from 'zod'
import { Alert, Badge, Button, Card, CardBody, CardHeader, FormField, Input, PageHeader, describedBy, useToast } from '@/components/ui'
import { authApi } from '@/features/auth/api'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { ChangePasswordForm } from '@/features/auth/components/ChangePasswordForm'
import { applyServerErrors } from '@/lib/forms'
import { ProfilePhoto } from '../components/ProfilePhoto'
import { formatDateTime, maskMobile } from '@/lib/format'

const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your full name').max(150),
  email: z.union([z.literal(''), z.email('Enter a valid email address')]),
})

export function ProfilePage() {
  const user = useCurrentUser()
  const { setUser } = useAuth()
  const toast = useToast()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)
  const isFarmer = user.role.portal === 'FARMER'

  useEffect(() => {
    if (location.hash === '#security') document.getElementById('security')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [location.hash])

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({ resolver: zodResolver(profileSchema), defaultValues: { full_name: user.full_name, email: user.email ?? '' } })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const updated = await authApi.updateProfile({ full_name: values.full_name, email: values.email || null })
      setUser(updated)
      reset({ full_name: updated.full_name, email: updated.email ?? '' })
      toast.success('Profile updated')
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['full_name', 'email']))
    }
  })

  return (
    <>
      <PageHeader
        title="My profile"
        description="Your photo, account details and security settings."
        breadcrumbs={isFarmer ? undefined : [{ label: 'Home', to: '/' }, { label: 'My profile' }]}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="h-fit">
          <CardBody className="flex flex-col items-center py-8 text-center">
            <ProfilePhoto />
            <p className="mt-3 text-base font-semibold text-slate-900">{user.full_name}</p>
            <p className="text-sm text-slate-500">{user.username}</p>
            <Badge tone="brand" className="mt-3">
              {user.role.name}
            </Badge>
          </CardBody>
          <dl className="divide-y divide-slate-100 border-t border-slate-100 px-5 text-sm">
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Mobile</dt>
              <dd className="text-right font-medium text-slate-800">{maskMobile(user.mobile)}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Member since</dt>
              <dd className="text-right font-medium text-slate-800">{formatDateTime(user.created_at)}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-slate-500">Last sign-in</dt>
              <dd className="text-right font-medium text-slate-800">{formatDateTime(user.last_login)}</dd>
            </div>
          </dl>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Personal details"
              description={
                isFarmer ? 'To change your mobile number, contact the cane office.' : 'Your mobile number and role are managed by the administrator.'
              }
            />
            <CardBody>
              <form onSubmit={onSubmit} noValidate className="space-y-5">
                {formError && <Alert tone="danger">{formError}</Alert>}
                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField id="full_name" label="Full name" error={errors.full_name?.message} required>
                    <Input
                      id="full_name"
                      autoComplete="name"
                      invalid={!!errors.full_name}
                      aria-describedby={describedBy('full_name', !!errors.full_name)}
                      {...register('full_name')}
                    />
                  </FormField>
                  <FormField id="email" label="Email" error={errors.email?.message} hint="Optional. Used for password reset if you have no mobile number.">
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      invalid={!!errors.email}
                      aria-describedby={describedBy('email', !!errors.email, true)}
                      {...register('email')}
                    />
                  </FormField>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
                    Save changes
                  </Button>
                </div>
              </form>
            </CardBody>
          </Card>

          <Card id="security" className="scroll-mt-24">
            <CardHeader title="Change password" description="Changing your password signs you out on all other devices." />
            <CardBody>
              <ChangePasswordForm onChanged={() => toast.success('Password updated', 'Other devices have been signed out.')} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  )
}
