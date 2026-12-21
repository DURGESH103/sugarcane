import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { Wand2 } from 'lucide-react'
import { Alert, Button, Checkbox, DialogFooter, Drawer, FormField, Input, PasswordInput, Select, describedBy, useToast } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import type { RoleCode } from '@/features/auth/types'
import { applyServerErrors } from '@/lib/forms'
import { useCreateUser, useUpdateUser } from '../api'
import { ROLE_OPTIONS, generateTempPassword } from '../roles'
import { createUserSchema, editUserSchema, type CreateUserValues } from '../schemas'
import type { UserListItem } from '../types'

const FIELDS = ['full_name', 'role', 'username', 'email', 'mobile', 'password', 'must_change_password'] as const

interface Props {
  open: boolean
  onClose: () => void
  user?: UserListItem | null
}

export function UserFormDrawer({ open, onClose, user }: Props) {
  const isEdit = !!user
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit user' : 'Create user'}
      description={isEdit ? `@${user?.username}` : 'Staff sign in with a username; farmers sign in with their mobile number.'}
    >
      {/* Mounted only while open, so every opening starts from the right defaults. */}
      {open && <UserForm user={user ?? null} onDone={onClose} />}
    </Drawer>
  )
}

function UserForm({ user, onDone }: { user: UserListItem | null; onDone: () => void }) {
  const me = useCurrentUser()
  const toast = useToast()
  const isEdit = !!user
  const createUser = useCreateUser()
  const updateUser = useUpdateUser()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    setError,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserValues>({
    resolver: (isEdit ? zodResolver(editUserSchema) : zodResolver(createUserSchema)) as Resolver<CreateUserValues>,
    defaultValues: user
      ? {
          full_name: user.full_name,
          role: user.role.code,
          username: user.username,
          email: user.email ?? '',
          mobile: user.mobile ?? '',
          password: '',
          must_change_password: true,
        }
      : { full_name: '', role: '', username: '', email: '', mobile: '', password: '', must_change_password: true },
  })

  const role = useWatch({ control, name: 'role' }) as RoleCode | ''
  const isFarmer = role === 'FARMER'
  const roleOptions = ROLE_OPTIONS.filter((r) => {
    if (r.code === 'SUPER_ADMIN' && me.role.code !== 'SUPER_ADMIN') return false
    // An account cannot move between the farmer and staff portals.
    if (user) return (r.code === 'FARMER') === (user.role.code === 'FARMER')
    return true
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      if (user) {
        await updateUser.mutateAsync({
          id: user.id,
          full_name: values.full_name,
          role: values.role as RoleCode,
          email: values.email || null,
          mobile: values.mobile || null,
        })
        toast.success('User updated', `${values.full_name}'s account was saved.`)
      } else {
        await createUser.mutateAsync({
          full_name: values.full_name,
          role: values.role as RoleCode,
          username: isFarmer ? undefined : values.username,
          email: values.email || null,
          mobile: values.mobile || null,
          password: values.password,
          must_change_password: values.must_change_password,
        })
        toast.success(
          'User created',
          isFarmer ? `${values.full_name} can sign in with ${values.mobile}.` : `${values.full_name} can sign in as ${values.username}.`,
        )
      }
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={isEdit ? 'Edit user' : 'Create user'}>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="full_name" label="Full name" error={errors.full_name?.message} required>
        <Input
          id="full_name"
          autoComplete="off"
          invalid={!!errors.full_name}
          aria-describedby={describedBy('full_name', !!errors.full_name)}
          {...register('full_name')}
        />
      </FormField>
      <FormField
        id="role"
        label="Role"
        error={errors.role?.message}
        required
        hint={isEdit ? 'Changing the role signs the user out of all devices.' : undefined}
      >
        <Select id="role" invalid={!!errors.role} aria-describedby={describedBy('role', !!errors.role, isEdit)} {...register('role')}>
          <option value="">Choose a role…</option>
          {roleOptions.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </Select>
      </FormField>
      {!isFarmer && !isEdit && (
        <FormField id="username" label="Username" error={errors.username?.message} hint="Used to sign in. Cannot be changed later." required>
          <Input
            id="username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            invalid={!!errors.username}
            aria-describedby={describedBy('username', !!errors.username, true)}
            {...register('username')}
          />
        </FormField>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          id="mobile"
          label="Mobile number"
          error={errors.mobile?.message}
          required={isFarmer}
          hint={isFarmer ? 'The farmer signs in with this number.' : undefined}
        >
          <Input
            id="mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="off"
            placeholder="10 digits"
            invalid={!!errors.mobile}
            aria-describedby={describedBy('mobile', !!errors.mobile, isFarmer)}
            {...register('mobile')}
          />
        </FormField>
        <FormField id="email" label="Email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="off"
            invalid={!!errors.email}
            aria-describedby={describedBy('email', !!errors.email)}
            {...register('email')}
          />
        </FormField>
      </div>
      {!isEdit && (
        <>
          <FormField
            id="password"
            label="Temporary password"
            error={errors.password?.message}
            hint="Share it with the user securely. At least 8 characters with a letter and a number."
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
              id="password"
              autoComplete="new-password"
              invalid={!!errors.password}
              aria-describedby={describedBy('password', !!errors.password, true)}
              {...register('password')}
            />
          </FormField>
          <Checkbox
            id="must_change_password"
            label="Require a password change at first sign-in"
            description="Recommended. The user must replace the temporary password before using the system."
            {...register('must_change_password')}
          />
        </>
      )}
      <DialogFooter inset="drawer">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isEdit ? 'Save changes' : 'Create user'}
        </Button>
      </DialogFooter>
    </form>
  )
}
