import { useState } from 'react'
import { AlertTriangle, ArrowRight, BadgeCheck, ClipboardCheck, FileSearch, FileUp, Plus, Search, Sprout, UserPlus, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Avatar, Button, Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Skeleton, StatCard } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import { useFarmers, useFarmerStats } from '../api'
import { FarmerStatusBadge } from '../components/FarmerStatusBadge'
import { SOURCE_LABELS, STATUS_LABELS, STATUS_TONES } from '../constants'
import type { FarmerStatus } from '../types'

const STATUS_ORDER: FarmerStatus[] = ['PENDING', 'VERIFIED', 'APPROVED', 'SUSPENDED', 'REJECTED']
const BAR_COLOURS: Record<FarmerStatus, string> = {
  PENDING: 'bg-amber-400',
  VERIFIED: 'bg-sky-500',
  APPROVED: 'bg-emerald-600',
  SUSPENDED: 'bg-slate-400',
  REJECTED: 'bg-red-500',
}

export function FarmersOverviewPage() {
  const { hasPermission } = useAuth()
  const navigate = useNavigate()
  const [term, setTerm] = useState('')
  const stats = useFarmerStats()
  const recent = useFarmers({ page: 1, page_size: 6, ordering: '-registered_at' })
  const s = stats.data
  const awaiting = s ? s.by_status.PENDING + s.by_status.VERIFIED : 0

  const tasks = [
    hasPermission(PERMISSIONS.FARMERS_VERIFY) && {
      to: '/farmers/pending',
      icon: ClipboardCheck,
      title: 'Review registrations',
      meta: s ? `${s.by_status.PENDING} waiting for verification` : '',
    },
    hasPermission(PERMISSIONS.FARMERS_APPROVE) && {
      to: '/farmers/pending?stage=approval',
      icon: BadgeCheck,
      title: 'Approve verified farmers',
      meta: s ? `${s.by_status.VERIFIED} ready for a decision` : '',
    },
    hasPermission(PERMISSIONS.FARMERS_VERIFY) && {
      to: '/farmers/documents',
      icon: FileSearch,
      title: 'Verify documents',
      meta: s ? `${s.pending_documents} documents to check` : '',
    },
    hasPermission(PERMISSIONS.FARMERS_VIEW) &&
      !!s?.needs_duplicate_review && {
        to: '/farmers/list?needs_duplicate_review=true',
        icon: AlertTriangle,
        title: 'Possible duplicates',
        meta: `${s.needs_duplicate_review} registrations to check`,
      },
    hasPermission(PERMISSIONS.FARMERS_CREATE) && { to: '/farmers/new', icon: UserPlus, title: 'Add a farmer', meta: 'Register a grower at the office' },
    hasPermission(PERMISSIONS.FARMERS_IMPORT) && { to: '/farmers/import', icon: FileUp, title: 'Import farmers', meta: 'From a CSV or Excel file' },
  ].filter(Boolean) as { to: string; icon: typeof Users; title: string; meta: string }[]

  return (
    <>
      <PageHeader
        title="Farmers"
        description="Registration, verification and approval of cane growers."
        actions={
          hasPermission(PERMISSIONS.FARMERS_CREATE) && (
            <Button icon={<Plus className="size-4" />} onClick={() => navigate('/farmers/new')}>
              Add farmer
            </Button>
          )
        }
      />

      <form
        role="search"
        className="mb-6"
        onSubmit={(e) => {
          e.preventDefault()
          navigate(term.trim() ? `/farmers/list?search=${encodeURIComponent(term.trim())}` : '/farmers/list')
        }}
      >
        <label htmlFor="farmer-quick-search" className="sr-only">
          Find a farmer
        </label>
        <div className="flex gap-2">
          <div className="flex-1">
            <Input
              id="farmer-quick-search"
              inputSize="lg"
              leading={<Search className="size-4.5" />}
              placeholder="Find a farmer by name, Farmer ID, application no. or mobile"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </div>
          <Button type="submit" size="lg">
            Search
          </Button>
        </div>
      </form>

      {stats.isError ? (
        <Card className="mb-6">
          <ErrorState message={ApiError.from(stats.error).message} onRetry={() => stats.refetch()} />
        </Card>
      ) : (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Approved farmers"
            value={s?.by_status.APPROVED.toLocaleString('en-IN')}
            icon={<Users className="size-5" />}
            loading={stats.isLoading}
          />
          <StatCard
            label="Awaiting a decision"
            value={awaiting.toLocaleString('en-IN')}
            icon={<ClipboardCheck className="size-5" />}
            tone="amber"
            loading={stats.isLoading}
            hint={s ? `${s.by_status.PENDING} pending · ${s.by_status.VERIFIED} verified` : undefined}
          />
          <StatCard
            label="Documents to verify"
            value={s?.pending_documents.toLocaleString('en-IN')}
            icon={<FileSearch className="size-5" />}
            tone="accent"
            loading={stats.isLoading}
          />
          <StatCard
            label="Registered in the last 30 days"
            value={s?.registered_last_30_days.toLocaleString('en-IN')}
            icon={<Sprout className="size-5" />}
            tone="navy"
            loading={stats.isLoading}
            hint={s ? `${s.self_registered_last_30_days} registered themselves online` : undefined}
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Latest registrations"
              actions={
                <Link to="/farmers/list" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
                  All farmers <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              }
            />
            {recent.isError ? (
              <ErrorState message={ApiError.from(recent.error).message} onRetry={() => recent.refetch()} />
            ) : recent.isLoading ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : recent.data?.items.length ? (
              <ul className="divide-y divide-slate-100">
                {recent.data.items.map((f) => (
                  <li key={f.id}>
                    <Link to={`/farmers/${f.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50">
                      <Avatar name={f.full_name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{f.full_name}</p>
                        <p className="truncate text-xs text-slate-500">
                          {f.village_name}, {f.taluka_name} · {SOURCE_LABELS[f.source]} · {formatRelative(f.registered_at)}
                        </p>
                      </div>
                      <FarmerStatusBadge status={f.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Sprout className="size-6" />} title="No registrations yet" description="New registrations will appear here." />
            )}
          </Card>

          <Card>
            <CardHeader title="Farmers by status" description={s ? `${s.total.toLocaleString('en-IN')} records in total` : undefined} />
            <div className="p-5">
              {stats.isLoading ? (
                <Skeleton className="h-3 w-full" />
              ) : s && s.total > 0 ? (
                <>
                  <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                    {STATUS_ORDER.filter((k) => s.by_status[k] > 0).map((k) => (
                      <span key={k} className={BAR_COLOURS[k]} style={{ width: `${(s.by_status[k] / s.total) * 100}%` }} />
                    ))}
                  </div>
                  <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                    {STATUS_ORDER.map((k) => (
                      <li key={k}>
                        <Link
                          to={`/farmers/list?status=${k}`}
                          className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50"
                          aria-label={`${STATUS_LABELS[k]}: ${s.by_status[k]}`}
                        >
                          <span className="flex items-center gap-2 text-slate-700">
                            <span className={`size-2.5 rounded-full ${BAR_COLOURS[k]}`} aria-hidden="true" />
                            {STATUS_LABELS[k]}
                          </span>
                          <span className={`font-semibold tabular-nums ${STATUS_TONES[k] === 'danger' ? 'text-red-700' : 'text-slate-900'}`}>
                            {s.by_status[k].toLocaleString('en-IN')}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-slate-500">No farmer records yet.</p>
              )}
            </div>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader title="Work to do" />
          {tasks.length ? (
            <ul className="divide-y divide-slate-100">
              {tasks.map((t) => (
                <li key={t.to}>
                  <Link to={t.to} className="flex min-h-16 items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700" aria-hidden="true">
                      <t.icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-900">{t.title}</span>
                      {t.meta && <span className="block text-xs text-slate-500">{t.meta}</span>}
                    </span>
                    <ArrowRight className="size-4 text-slate-400" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-slate-500">You can view farmer records. Reviews and approvals are done by other roles.</p>
          )}
        </Card>
      </div>
    </>
  )
}
