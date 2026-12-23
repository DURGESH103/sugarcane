import { useEffect, useState } from 'react'
import { KeyRound, Lock, MoreVertical, Pencil, Plus, ShieldCheck, UserCheck, UserX, Users } from 'lucide-react'
import { useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  IconButton,
  MenuItem,
  PageHeader,
  Pagination,
  Popover,
  SearchInput,
  Select,
  useToast,
  type Column,
} from '@/components/ui'
import { UserAvatar } from '@/features/auth/components/UserAvatar'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS, type RoleCode } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatRelative, maskMobile } from '@/lib/format'
import { useDebounced } from '@/lib/useDebounced'
import { useSetActive, useUsers } from '../api'
import { PermissionOverridesDrawer } from '../components/PermissionOverridesDrawer'
import { SetPasswordModal } from '../components/SetPasswordModal'
import { UserFormDrawer } from '../components/UserFormDrawer'
import { ROLE_OPTIONS, roleTone } from '../roles'
import type { UserFilters, UserListItem } from '../types'

export function UsersPage() {
  const { hasPermission, user: me } = useAuth()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search)
  const [filters, setFilters] = useState<UserFilters>({ page: 1, page_size: 20, role: '', is_active: '' })
  const [formOpen, setFormOpen] = useState(() => params.get('new') === '1' && hasPermission(PERMISSIONS.USERS_CREATE))
  const [editing, setEditing] = useState<UserListItem | null>(null)
  const [passwordFor, setPasswordFor] = useState<UserListItem | null>(null)
  const [permissionsFor, setPermissionsFor] = useState<UserListItem | null>(null)
  const [toggling, setToggling] = useState<UserListItem | null>(null)
  const setActive = useSetActive()

  const query = useUsers({ ...filters, search: debouncedSearch || undefined })
  const can = {
    create: hasPermission(PERMISSIONS.USERS_CREATE),
    update: hasPermission(PERMISSIONS.USERS_UPDATE),
    deactivate: hasPermission(PERMISSIONS.USERS_DEACTIVATE),
    password: hasPermission(PERMISSIONS.USERS_RESET_PASSWORD),
    permissions: hasPermission(PERMISSIONS.ROLES_VIEW),
  }

  // Deep link from the dashboard (/admin/users?new=1) opens the create form once; drop the flag from the URL.
  useEffect(() => {
    if (params.has('new')) {
      const next = new URLSearchParams(params)
      next.delete('new')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const isProtected = (u: UserListItem) => u.role.code === 'SUPER_ADMIN' && me?.role.code !== 'SUPER_ADMIN'

  const confirmToggle = async () => {
    if (!toggling) return
    try {
      await setActive.mutateAsync({ id: toggling.id, active: !toggling.is_active })
      toast.success(
        toggling.is_active ? 'User deactivated' : 'User activated',
        toggling.is_active ? `${toggling.full_name} can no longer sign in.` : `${toggling.full_name} can sign in again.`,
      )
    } catch (error) {
      toast.error('Could not update the account', ApiError.from(error).message)
    } finally {
      setToggling(null)
    }
  }

  const renderActions = (row: UserListItem) => {
    const self = row.id === me?.id
    const locked = isProtected(row)
    const items = [
      can.update &&
        !locked && {
          key: 'edit',
          label: 'Edit details',
          icon: <Pencil className="size-4" />,
          run: () => {
            setEditing(row)
            setFormOpen(true)
          },
        },
      can.password && !locked && !self && { key: 'pw', label: 'Set temporary password', icon: <KeyRound className="size-4" />, run: () => setPasswordFor(row) },
      can.permissions &&
        row.role.code !== 'FARMER' && {
          key: 'perm',
          label: 'Individual permissions',
          icon: <ShieldCheck className="size-4" />,
          run: () => setPermissionsFor(row),
        },
      can.deactivate &&
        !locked &&
        !self && {
          key: 'toggle',
          label: row.is_active ? 'Deactivate' : 'Activate',
          icon: row.is_active ? <UserX className="size-4" /> : <UserCheck className="size-4" />,
          danger: row.is_active,
          run: () => setToggling(row),
        },
    ].filter(Boolean) as { key: string; label: string; icon: React.ReactNode; danger?: boolean; run: () => void }[]
    if (!items.length) return null
    return (
      <Popover
        label={`Actions for ${row.full_name}`}
        panelClassName="w-60"
        trigger={(props) => (
          <IconButton
            {...props}
            label={`Actions for ${row.full_name}`}
            onClick={(e) => {
              e.stopPropagation()
              props.onClick()
            }}
          >
            <MoreVertical className="size-4.5" />
          </IconButton>
        )}
      >
        {(close) => (
          <div className="py-1">
            {items.map((item) => (
              <MenuItem
                key={item.key}
                icon={item.icon}
                tone={item.danger ? 'danger' : 'default'}
                onSelect={() => {
                  close()
                  item.run()
                }}
              >
                {item.label}
              </MenuItem>
            ))}
          </div>
        )}
      </Popover>
    )
  }

  const status = (u: UserListItem) =>
    !u.is_active ? (
      <Badge tone="neutral">Deactivated</Badge>
    ) : u.is_locked ? (
      <Badge tone="danger">
        <Lock className="size-3" aria-hidden="true" /> Locked
      </Badge>
    ) : u.must_change_password ? (
      <Badge tone="warning">Password change pending</Badge>
    ) : (
      <Badge tone="success" dot>
        Active
      </Badge>
    )

  const columns: Column<UserListItem>[] = [
    {
      key: 'name',
      header: 'User',
      cell: (u) => (
        <div className="flex items-center gap-3">
          <UserAvatar name={u.full_name} version={u.photo_updated_at} owner={u.id} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{u.full_name}</p>
            <p className="truncate text-xs text-slate-500">@{u.username}</p>
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Role', cell: (u) => <Badge tone={roleTone(u.role.code)}>{u.role.name}</Badge> },
    {
      key: 'contact',
      header: 'Contact',
      cell: (u) => (
        <div className="text-sm">
          <p className="text-slate-700">{u.mobile ? maskMobile(u.mobile) : '—'}</p>
          <p className="truncate text-xs text-slate-500">{u.email ?? ''}</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: status },
    { key: 'last', header: 'Last sign-in', cell: (u) => <span className="text-slate-500">{u.last_login ? formatRelative(u.last_login) : 'Never'}</span> },
    { key: 'actions', header: <span className="sr-only">Actions</span>, cell: (u) => renderActions(u), className: 'w-12 text-right' },
  ]

  return (
    <>
      <PageHeader
        title="Users"
        description="Staff and farmer accounts. Accounts are deactivated, never deleted, so history is preserved."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Users' }]}
        actions={
          can.create && (
            <Button
              icon={<Plus className="size-4" />}
              onClick={() => {
                setEditing(null)
                setFormOpen(true)
              }}
            >
              New user
            </Button>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_200px_170px]">
          <SearchInput
            label="Search users"
            placeholder="Search name, username, mobile or email"
            value={search}
            onChange={(v) => {
              setSearch(v)
              setFilters((f) => ({ ...f, page: 1 }))
            }}
          />
          <Select
            aria-label="Filter by role"
            value={filters.role}
            onChange={(e) => setFilters((f) => ({ ...f, role: e.target.value as RoleCode | '', page: 1 }))}
          >
            <option value="">All roles</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by status"
            value={filters.is_active}
            onChange={(e) => setFilters((f) => ({ ...f, is_active: e.target.value as UserFilters['is_active'], page: 1 }))}
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Deactivated</option>
          </Select>
        </div>
        <DataTable
          caption="Users"
          columns={columns}
          rows={query.data?.items}
          rowKey={(u) => u.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          empty={{
            icon: <Users className="size-6" />,
            title: search || filters.role || filters.is_active ? 'No users match your filters' : 'No users yet',
            description: search || filters.role || filters.is_active ? 'Try a different search or clear the filters.' : undefined,
          }}
          mobileCard={(u) => (
            <div className="flex items-start gap-3">
              <UserAvatar name={u.full_name} version={u.photo_updated_at} owner={u.id} size="sm" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{u.full_name}</p>
                    <p className="truncate text-xs text-slate-500">@{u.username}</p>
                  </div>
                  {renderActions(u)}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={roleTone(u.role.code)}>{u.role.name}</Badge>
                  {status(u)}
                </div>
                <p className="text-xs text-slate-500">
                  {u.mobile ? maskMobile(u.mobile) : u.email} · {u.last_login ? `Signed in ${formatRelative(u.last_login)}` : 'Never signed in'}
                </p>
              </div>
            </div>
          )}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => setFilters((f) => ({ ...f, page }))} disabled={query.isFetching} />
      </Card>

      <UserFormDrawer open={formOpen} user={editing} onClose={() => setFormOpen(false)} />
      <SetPasswordModal user={passwordFor} onClose={() => setPasswordFor(null)} />
      <PermissionOverridesDrawer user={permissionsFor} onClose={() => setPermissionsFor(null)} />
      <ConfirmDialog
        open={!!toggling}
        title={toggling?.is_active ? 'Deactivate this user?' : 'Activate this user?'}
        message={
          toggling?.is_active ? (
            <>
              <strong className="text-slate-800">{toggling.full_name}</strong> will be signed out everywhere and will not be able to sign in. Their records and
              history are kept.
            </>
          ) : (
            <>
              <strong className="text-slate-800">{toggling?.full_name}</strong> will be able to sign in again.
            </>
          )
        }
        confirmLabel={toggling?.is_active ? 'Deactivate' : 'Activate'}
        tone={toggling?.is_active ? 'danger' : 'primary'}
        loading={setActive.isPending}
        onConfirm={confirmToggle}
        onCancel={() => setToggling(null)}
      />
    </>
  )
}
