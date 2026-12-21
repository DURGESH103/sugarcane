import { useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, useToast } from '@/components/ui'
import { useAuth, useCurrentUser } from '../AuthProvider'
import { ChangePasswordForm } from '../components/ChangePasswordForm'
import { homePathFor, loginPathFor } from '../portal'

/** Shown when an administrator set a temporary password; the user must replace it before continuing. */
export function ChangePasswordPage() {
  const user = useCurrentUser()
  const { logout } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()

  return (
    <AuthLayout title="Set a new password" subtitle={`Signed in as ${user.full_name}`}>
      {user.must_change_password && (
        <Alert tone="warning" className="mb-6" title="Password change required">
          Your account is using a temporary password. Choose a new one to continue.
        </Alert>
      )}
      <ChangePasswordForm
        submitLabel="Save and continue"
        onChanged={(updated) => {
          toast.success('Password updated')
          navigate(homePathFor(updated), { replace: true })
        }}
      />
      <Button
        variant="link"
        className="mt-6 text-slate-500"
        onClick={async () => {
          const target = loginPathFor(user.role.portal)
          await logout()
          navigate(target, { replace: true })
        }}
      >
        Sign out instead
      </Button>
    </AuthLayout>
  )
}
