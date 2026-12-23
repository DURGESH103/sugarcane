import { ChevronDown, KeyRound, LogOut, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { MenuItem, Popover } from '@/components/ui'
import { useAuth, useCurrentUser } from '@/features/auth/AuthProvider'
import { UserAvatar } from '@/features/auth/components/UserAvatar'
import { loginPathFor, profilePathFor } from '@/features/auth/portal'

export function ProfileMenu() {
  const user = useCurrentUser()
  const { logout } = useAuth()
  const navigate = useNavigate()

  const signOut = async () => {
    const target = loginPathFor(user.role.portal)
    await logout()
    navigate(target, { replace: true })
  }

  return (
    <Popover
      label="Account menu"
      panelClassName="w-64"
      trigger={(props) => (
        <button
          {...props}
          type="button"
          className="flex items-center gap-2 rounded-lg p-1 pr-2 text-left transition-colors hover:bg-slate-100"
          aria-label={`Account menu for ${user.full_name}`}
        >
          <UserAvatar name={user.full_name} version={user.photo_updated_at} size="sm" />
          <span className="hidden min-w-0 lg:block">
            <span className="block max-w-36 truncate text-sm font-medium text-slate-800">{user.full_name}</span>
            <span className="block max-w-36 truncate text-xs text-slate-500">{user.role.name}</span>
          </span>
          <ChevronDown className="hidden size-4 text-slate-400 lg:block" aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="truncate text-sm font-semibold text-slate-900">{user.full_name}</p>
            <p className="truncate text-xs text-slate-500">{user.email ?? user.mobile ?? user.username}</p>
            <p className="mt-1.5 inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800">{user.role.name}</p>
          </div>
          <div className="py-1">
            <MenuItem
              icon={<UserRound className="size-4" />}
              onSelect={() => {
                close()
                navigate(profilePathFor(user))
              }}
            >
              My profile
            </MenuItem>
            <MenuItem
              icon={<KeyRound className="size-4" />}
              onSelect={() => {
                close()
                navigate(`${profilePathFor(user)}#security`)
              }}
            >
              Change password
            </MenuItem>
          </div>
          <div className="border-t border-slate-100 py-1">
            <MenuItem icon={<LogOut className="size-4" />} tone="danger" onSelect={signOut}>
              Sign out
            </MenuItem>
          </div>
        </>
      )}
    </Popover>
  )
}
