import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { CalendarRange, Pencil, Plus } from 'lucide-react'
import type { z } from 'zod'
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  ReasonDialog,
  Textarea,
  describedBy,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { applyServerErrors } from '@/lib/forms'
import { useSaveSeason, useSeasonAction, useSeasons, type SeasonAction } from '../api'
import { SEASON_TONES, seasonSchema, suggestSeasonCode, type SeasonValues } from '../schemas'
import type { Season } from '../types'

const ACTION_COPY: Record<SeasonAction, { title: string; confirm: string; describe: (s: Season) => string; requireText: boolean; tone: 'primary' | 'danger' }> =
  {
    open: {
      title: 'Open season',
      confirm: 'Open season',
      describe: (s) => `${s.name} becomes the active season. New crop registrations and all cane deliveries will belong to it.`,
      requireText: false,
      tone: 'primary',
    },
    close: {
      title: 'Close season',
      confirm: 'Close season',
      describe: (s) =>
        `No more deliveries or new crops can be added to ${s.name}. All records stay available. Deliveries still open must be finished or cancelled first.`,
      requireText: false,
      tone: 'danger',
    },
    reopen: {
      title: 'Reopen season',
      confirm: 'Reopen',
      describe: (s) => `${s.name} becomes the active season again. The reason is kept in the audit trail.`,
      requireText: true,
      tone: 'primary',
    },
  }

export function SeasonsPage() {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.SEASONS_MANAGE)
  const toast = useToast()
  const seasons = useSeasons()
  const action = useSeasonAction()
  const [editing, setEditing] = useState<Season | 'new' | null>(null)
  const [pending, setPending] = useState<{ season: Season; action: SeasonAction } | null>(null)
  const active = seasons.data?.find((s) => s.status === 'ACTIVE')

  const columns: Column<Season>[] = [
    {
      key: 'name',
      header: 'Season',
      cell: (s) => (
        <div>
          <p className="font-medium text-slate-900">{s.name}</p>
          <p className="font-mono text-xs text-slate-500">{s.code}</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Dates',
      cell: (s) => (
        <span className="whitespace-nowrap">
          {formatDate(s.start_date)} – {formatDate(s.end_date)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (s) => (
        <Badge tone={SEASON_TONES[s.status]} dot>
          {s.status_label}
        </Badge>
      ),
    },
    {
      key: 'when',
      header: 'Opened / closed',
      cell: (s) => (
        <div className="text-xs text-slate-500">
          {s.opened_at && <p>Opened {formatDateTime(s.opened_at)}</p>}
          {s.closed_at && <p>Closed {formatDateTime(s.closed_at)}</p>}
          {!s.opened_at && !s.closed_at && '—'}
        </div>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">Actions</span>,
            className: 'text-right',
            cell: (s: Season) => <SeasonActions season={s} onEdit={() => setEditing(s)} onAction={(a) => setPending({ season: s, action: a })} />,
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Factory seasons"
        description="Crushing seasons. Crops and deliveries belong to a season; only one season is active at a time."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Seasons' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Add season
            </Button>
          )
        }
      />
      {seasons.data && !active && (
        <Alert tone="warning" className="mb-4" title="No season is active">
          Cane deliveries cannot be registered until a season is opened{canManage ? '.' : '. Ask a factory manager to open one.'}
        </Alert>
      )}
      <Card>
        <DataTable
          caption="Factory seasons"
          columns={columns}
          rows={seasons.data}
          rowKey={(s) => s.id}
          loading={seasons.isLoading}
          error={seasons.isError ? ApiError.from(seasons.error).message : null}
          onRetry={() => seasons.refetch()}
          empty={{
            icon: <CalendarRange className="size-6" />,
            title: 'No seasons yet',
            description: canManage ? 'Add the current crushing season to start registering crops and deliveries.' : 'A factory manager adds seasons here.',
            action: canManage ? (
              <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
                Add season
              </Button>
            ) : undefined,
          }}
          mobileCard={(s) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(s.start_date)} – {formatDate(s.end_date)}
                  </p>
                </div>
                <Badge tone={SEASON_TONES[s.status]} dot>
                  {s.status_label}
                </Badge>
              </div>
              {canManage && <SeasonActions season={s} onEdit={() => setEditing(s)} onAction={(a) => setPending({ season: s, action: a })} />}
            </div>
          )}
        />
      </Card>

      <Drawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add season' : 'Edit season'}
        description="Dates must not overlap another season."
      >
        {editing !== null && <SeasonForm season={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Drawer>

      {pending && (
        <ReasonDialog
          open
          onClose={() => setPending(null)}
          title={ACTION_COPY[pending.action].title}
          description={ACTION_COPY[pending.action].describe(pending.season)}
          requireText={ACTION_COPY[pending.action].requireText}
          confirmLabel={ACTION_COPY[pending.action].confirm}
          tone={ACTION_COPY[pending.action].tone}
          onConfirm={async (text) => {
            const season = await action.mutateAsync({ id: pending.season.id, action: pending.action, text })
            toast.success(`Season ${season.name} is ${season.status_label.toLowerCase()}`)
          }}
        />
      )}
    </>
  )
}

function SeasonActions({ season, onEdit, onAction }: { season: Season; onEdit: () => void; onAction: (a: SeasonAction) => void }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {season.status !== 'CLOSED' && (
        <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={onEdit}>
          Edit
        </Button>
      )}
      {season.status === 'PLANNED' && (
        <Button size="sm" variant="outline" onClick={() => onAction('open')}>
          Open
        </Button>
      )}
      {season.status === 'ACTIVE' && (
        <Button size="sm" variant="outline" onClick={() => onAction('close')}>
          Close
        </Button>
      )}
      {season.status === 'CLOSED' && (
        <Button size="sm" variant="outline" onClick={() => onAction('reopen')}>
          Reopen
        </Button>
      )}
    </div>
  )
}

const FIELDS = ['name', 'code', 'start_date', 'end_date', 'remarks'] as const

function SeasonForm({ season, onDone }: { season: Season | null; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveSeason(season?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<SeasonValues, unknown, z.output<typeof seasonSchema>>({
    resolver: zodResolver(seasonSchema),
    defaultValues: season
      ? { name: season.name, code: season.code, start_date: season.start_date, end_date: season.end_date, remarks: season.remarks }
      : { name: '', code: '', start_date: '', end_date: '', remarks: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync(values)
      toast.success(season ? 'Season saved' : 'Season added', `${saved.name} (${saved.code})`)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  const field = (name: (typeof FIELDS)[number]) => ({ invalid: !!errors[name], 'aria-describedby': describedBy(name, !!errors[name]) })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={season ? 'Edit season' : 'Add season'}>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="name" label="Season name" error={errors.name?.message} required>
        <Input
          id="name"
          placeholder="2026-27"
          {...field('name')}
          {...register('name', {
            onChange: (e) => {
              if (!season && !dirtyFields.code) setValue('code', suggestSeasonCode(e.target.value))
            },
          })}
        />
      </FormField>
      <FormField id="code" label="Short code" error={errors.code?.message} hint="Used in delivery and crop numbers, for example DL-2627-000001." required>
        <Input
          id="code"
          className="font-mono uppercase"
          {...field('code')}
          aria-describedby={describedBy('code', !!errors.code, true)}
          {...register('code', { onBlur: () => setValue('code', getValues('code').toUpperCase()) })}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="start_date" label="Starts on" error={errors.start_date?.message} required>
          <Input id="start_date" type="date" {...field('start_date')} {...register('start_date')} />
        </FormField>
        <FormField id="end_date" label="Ends on" error={errors.end_date?.message} required>
          <Input id="end_date" type="date" {...field('end_date')} {...register('end_date')} />
        </FormField>
      </div>
      <FormField id="remarks" label="Remarks" error={errors.remarks?.message}>
        <Textarea id="remarks" rows={2} {...field('remarks')} {...register('remarks')} />
      </FormField>
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {season ? 'Save season' : 'Add season'}
        </Button>
      </DialogFooter>
    </form>
  )
}
