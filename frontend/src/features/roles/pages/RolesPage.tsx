import { useMemo, useState } from 'react'
import { Lock, ShieldCheck, Users } from 'lucide-react'
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, EmptyState, ErrorState, PageHeader, SkeletonText, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { usePermissionCatalog, useRoles, useUpdateRolePermissions } from '../api'
import type { PermissionDef, Role } from '../types'

const portalLabel = { ADMIN: 'Administration', STAFF: 'Staff', FARMER: 'Farmer portal' }

export function RolesPage() {
  const roles = useRoles()
  const catalog = usePermissionCatalog()
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const selected = roles.data?.find((r) => r.id === selectedId) ?? roles.data?.[0] ?? null
  const failed = roles.isError || catalog.isError

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="What each role can do. Changes apply to every user with the role immediately."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Roles & permissions' }]}
      />
      {failed && (
        <Card>
          <ErrorState
            message={ApiError.from(roles.error ?? catalog.error).message}
            onRetry={() => {
              roles.refetch()
              catalog.refetch()
            }}
          />
        </Card>
      )}
      {!failed && (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <Card className="h-fit overflow-hidden">
            <CardHeader title="Roles" description={roles.data ? `${roles.data.length} system roles` : undefined} />
            {roles.isLoading ? (
              <CardBody>
                <SkeletonText lines={7} />
              </CardBody>
            ) : (
              <ul role="listbox" aria-label="Roles" className="divide-y divide-slate-100">
                {roles.data?.map((role) => (
                  <li key={role.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={role.id === selected?.id}
                      onClick={() => setSelectedId(role.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors',
                        role.id === selected?.id ? 'bg-brand-50' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className="min-w-0">
                        <span className={cn('block text-sm font-medium', role.id === selected?.id ? 'text-brand-800' : 'text-slate-900')}>{role.name}</span>
                        <span className="block text-xs text-slate-500">{portalLabel[role.portal]}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
                        <Users className="size-3.5" aria-hidden="true" />
                        {role.user_count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {selected && catalog.data ? (
            <RoleEditor key={selected.id} role={selected} catalog={catalog.data} />
          ) : (
            <Card className="p-6">
              <SkeletonText lines={8} />
            </Card>
          )}
        </div>
      )}
    </>
  )
}

function RoleEditor({ role, catalog }: { role: Role; catalog: PermissionDef[] }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const update = useUpdateRolePermissions()
  const canManage = hasPermission(PERMISSIONS.ROLES_MANAGE) && role.editable
  const [granted, setGranted] = useState(() => new Set(role.permissions))
  const [error, setError] = useState<string | null>(null)

  const grouped = useMemo(() => {
    const map = new Map<string, PermissionDef[]>()
    for (const p of catalog) map.set(p.module, [...(map.get(p.module) ?? []), p])
    return [...map.entries()]
  }, [catalog])

  const dirty = granted.size !== role.permissions.length || role.permissions.some((p) => !granted.has(p))

  const toggle = (code: string) =>
    setGranted((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })

  const save = async () => {
    setError(null)
    try {
      await update.mutateAsync({ id: role.id, permissions: [...granted] })
      toast.success('Role updated', `${role.name} permissions were saved.`)
    } catch (e) {
      setError(ApiError.from(e).message)
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4.5 text-brand-700" aria-hidden="true" /> {role.name}
          </span>
        }
        description={role.description}
        actions={<Badge tone={role.portal === 'FARMER' ? 'accent' : role.portal === 'ADMIN' ? 'brand' : 'neutral'}>{portalLabel[role.portal]}</Badge>}
      />
      <CardBody className="space-y-6">
        {!role.editable && (
          <Alert tone="info" title={role.code === 'SUPER_ADMIN' ? 'Full access' : 'Own records only'}>
            {role.code === 'SUPER_ADMIN'
              ? 'The Super Admin role always has every permission and cannot be restricted.'
              : 'Farmers can only see and act on their own records. Staff permissions cannot be granted to this role.'}
          </Alert>
        )}
        {role.editable && !hasPermission(PERMISSIONS.ROLES_MANAGE) && <Alert>You can view this role. Only a Super Admin can change role permissions.</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        {catalog.length === 0 && <EmptyState title="No permissions defined" />}
        {grouped.map(([module, perms]) => (
          <fieldset key={module}>
            <legend className="mb-3 text-xs font-semibold tracking-wider text-slate-500 uppercase">{module}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {perms.map((p) => (
                <div key={p.code} className={cn('rounded-lg border px-4 py-3', granted.has(p.code) ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200')}>
                  <Checkbox
                    id={`perm-${role.id}-${p.code}`}
                    checked={role.code === 'SUPER_ADMIN' || granted.has(p.code)}
                    disabled={!canManage}
                    onChange={() => toggle(p.code)}
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        {p.name}
                        {!canManage && <Lock className="size-3 text-slate-400" aria-hidden="true" />}
                      </span>
                    }
                    description={p.description}
                  />
                </div>
              ))}
            </div>
          </fieldset>
        ))}
        {canManage && (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" disabled={!dirty || update.isPending} onClick={() => setGranted(new Set(role.permissions))}>
              Discard changes
            </Button>
            <Button onClick={save} loading={update.isPending} disabled={!dirty}>
              Save permissions
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
