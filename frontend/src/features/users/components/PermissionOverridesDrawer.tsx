import { useMemo, useState } from 'react'
import { Alert, Badge, Button, DialogFooter, Drawer, ErrorState, Input, SkeletonText, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { usePermissionCatalog, useRoles } from '@/features/roles/api'
import type { PermissionDef } from '@/features/roles/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { useOverrides, useSaveOverrides } from '../api'
import type { PermissionOverride, UserListItem } from '../types'

type Choice = 'ROLE' | 'ALLOW' | 'DENY'

export function PermissionOverridesDrawer({ user, onClose }: { user: UserListItem | null; onClose: () => void }) {
  return (
    <Drawer
      open={!!user}
      onClose={onClose}
      title="Individual permissions"
      description={user ? `${user.full_name} · ${user.role.name}` : undefined}
      width="sm:max-w-xl"
    >
      {user && <OverridesLoader user={user} onDone={onClose} />}
    </Drawer>
  )
}

function OverridesLoader({ user, onDone }: { user: UserListItem; onDone: () => void }) {
  const catalog = usePermissionCatalog()
  const roles = useRoles()
  const overrides = useOverrides(user.id)
  const loading = catalog.isLoading || roles.isLoading || overrides.isLoading
  const failed = catalog.isError || roles.isError || overrides.isError

  if (failed)
    return (
      <ErrorState
        onRetry={() => {
          catalog.refetch()
          roles.refetch()
          overrides.refetch()
        }}
      />
    )
  if (loading || !catalog.data || !roles.data || !overrides.data) return <SkeletonText lines={8} />
  const roleGrants = new Set(roles.data.find((r) => r.code === user.role.code)?.permissions ?? [])
  return <OverridesEditor user={user} catalog={catalog.data} roleGrants={roleGrants} initial={overrides.data} onDone={onDone} />
}

function OverridesEditor({
  user,
  catalog,
  roleGrants,
  initial,
  onDone,
}: {
  user: UserListItem
  catalog: PermissionDef[]
  roleGrants: Set<string>
  initial: PermissionOverride[]
  onDone: () => void
}) {
  const toast = useToast()
  const { hasPermission, user: me } = useAuth()
  const save = useSaveOverrides()
  const canEdit = hasPermission(PERMISSIONS.USERS_MANAGE_PERMISSIONS) && user.id !== me?.id && user.role.code !== 'SUPER_ADMIN' && user.role.code !== 'FARMER'
  const [choices, setChoices] = useState<Record<string, Choice>>(() => Object.fromEntries(initial.map((o) => [o.permission, o.effect])))
  const [reasons, setReasons] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((o) => [o.permission, o.reason])))
  const [error, setError] = useState<string | null>(null)

  const grouped = useMemo(() => {
    const map = new Map<string, PermissionDef[]>()
    for (const p of catalog) map.set(p.module, [...(map.get(p.module) ?? []), p])
    return [...map.entries()]
  }, [catalog])

  const submit = async () => {
    setError(null)
    const payload = Object.entries(choices)
      .filter(([, c]) => c !== 'ROLE')
      .map(([permission, effect]) => ({ permission, effect: effect as 'ALLOW' | 'DENY', reason: reasons[permission] ?? '' }))
    try {
      await save.mutateAsync({ id: user.id, overrides: payload })
      toast.success('Permissions saved', `Changes apply to ${user.full_name} immediately.`)
      onDone()
    } catch (e) {
      setError(ApiError.from(e).message)
    }
  }

  return (
    <div>
      <p className="mb-5 text-sm text-slate-500">
        Overrides change what this user can do compared with their role. Use them sparingly and record a reason; prefer changing the role when many users need
        the same access.
      </p>
      {user.role.code === 'SUPER_ADMIN' && <Alert className="mb-5">Super Admins always have every permission.</Alert>}
      {user.id === me?.id && <Alert className="mb-5">You cannot change your own permissions.</Alert>}
      {error && (
        <Alert tone="danger" className="mb-5">
          {error}
        </Alert>
      )}
      <div className="space-y-6">
        {grouped.map(([module, perms]) => (
          <fieldset key={module}>
            <legend className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">{module}</legend>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {perms.map((p) => {
                const choice = choices[p.code] ?? 'ROLE'
                const effective = user.role.code === 'SUPER_ADMIN' || choice === 'ALLOW' || (choice === 'ROLE' && roleGrants.has(p.code))
                return (
                  <li key={p.code} className="space-y-3 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{p.description}</p>
                      </div>
                      <Badge tone={effective ? 'success' : 'neutral'}>{effective ? 'Allowed' : 'Not allowed'}</Badge>
                    </div>
                    <div role="radiogroup" aria-label={`${p.name} setting`} className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                      {(['ROLE', 'ALLOW', 'DENY'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={choice === c}
                          disabled={!canEdit}
                          onClick={() => setChoices((prev) => ({ ...prev, [p.code]: c }))}
                          className={cn(
                            'h-9 rounded-md text-xs font-medium transition-colors disabled:cursor-not-allowed',
                            choice === c
                              ? cn('bg-white shadow-sm', c === 'DENY' ? 'text-red-700' : c === 'ALLOW' ? 'text-emerald-700' : 'text-slate-800')
                              : 'text-slate-500 hover:text-slate-800',
                          )}
                        >
                          {c === 'ROLE' ? `Role (${roleGrants.has(p.code) ? 'yes' : 'no'})` : c === 'ALLOW' ? 'Allow' : 'Deny'}
                        </button>
                      ))}
                    </div>
                    {choice !== 'ROLE' && (
                      <Input
                        aria-label={`Reason for ${p.name} override`}
                        placeholder="Reason (recommended)"
                        value={reasons[p.code] ?? ''}
                        disabled={!canEdit}
                        maxLength={255}
                        onChange={(e) => setReasons((prev) => ({ ...prev, [p.code]: e.target.value }))}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </fieldset>
        ))}
      </div>
      <DialogFooter inset="drawer">
        <Button variant="outline" onClick={onDone} disabled={save.isPending}>
          {canEdit ? 'Cancel' : 'Close'}
        </Button>
        {canEdit && (
          <Button onClick={submit} loading={save.isPending}>
            Save permissions
          </Button>
        )}
      </DialogFooter>
    </div>
  )
}
