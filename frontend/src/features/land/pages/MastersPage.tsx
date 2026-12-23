import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Lock, Pencil, Plus, Ruler, Sprout } from 'lucide-react'
import { z } from 'zod'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  Textarea,
  describedBy,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { useAreaUnits, useSaveAreaUnit, useSaveVariety, useVarieties } from '../api'
import type { AreaUnit, CaneVariety } from '../types'

export function MastersPage() {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.VARIETIES_MANAGE)
  const varieties = useVarieties(true)
  const units = useAreaUnits(true)
  const [variety, setVariety] = useState<CaneVariety | 'new' | null>(null)
  const [unit, setUnit] = useState<AreaUnit | 'new' | null>(null)

  const varietyColumns: Column<CaneVariety>[] = [
    { key: 'code', header: 'Code', cell: (v) => <span className="font-medium text-slate-900">{v.code}</span> },
    { key: 'name', header: 'Name', cell: (v) => (v.name === v.code ? '—' : v.name) },
    { key: 'description', header: 'Notes', cell: (v) => <span className="text-xs text-slate-500">{v.description || '—'}</span> },
    { key: 'state', header: 'In use', cell: (v) => (v.is_active ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">Retired</Badge>) },
    ...(canManage
      ? [
          {
            key: 'edit',
            header: <span className="sr-only">Edit</span>,
            className: 'text-right',
            cell: (v: CaneVariety) => (
              <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setVariety(v)}>
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ]

  const unitColumns: Column<AreaUnit>[] = [
    {
      key: 'name',
      header: 'Unit',
      cell: (u) => (
        <span className="flex items-center gap-2 font-medium text-slate-900">
          {u.name}
          {u.is_system && <Lock className="size-3.5 text-slate-400" aria-label="Standard unit" />}
        </span>
      ),
    },
    { key: 'code', header: 'Code', cell: (u) => <span className="font-mono text-xs">{u.code}</span> },
    {
      key: 'size',
      header: 'Size in hectares',
      cell: (u) =>
        u.hectares_per_unit ? <span className="tabular-nums">{Number(u.hectares_per_unit)}</span> : <span className="text-xs text-amber-700">Not set</span>,
    },
    { key: 'state', header: 'In use', cell: (u) => (u.is_active ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">Retired</Badge>) },
    ...(canManage
      ? [
          {
            key: 'edit',
            header: <span className="sr-only">Edit</span>,
            className: 'text-right',
            cell: (u: AreaUnit) =>
              u.is_system ? null : (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setUnit(u)}>
                  Edit
                </Button>
              ),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title="Varieties and units"
        description="The cane varieties your factory accepts and the land units used in your area."
        breadcrumbs={[{ label: 'Land', to: '/land' }, { label: 'Varieties and units' }]}
      />
      <div className="space-y-6">
        <Card>
          <CardHeader
            title="Cane varieties"
            description="Retired varieties stay on old crops and deliveries but cannot be chosen for new ones."
            actions={
              canManage && (
                <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setVariety('new')}>
                  Add variety
                </Button>
              )
            }
          />
          <DataTable
            caption="Cane varieties"
            columns={varietyColumns}
            rows={varieties.data}
            rowKey={(v) => v.id}
            loading={varieties.isLoading}
            error={varieties.isError ? ApiError.from(varieties.error).message : null}
            onRetry={() => varieties.refetch()}
            empty={{
              icon: <Sprout className="size-6" />,
              title: 'No varieties yet',
              description: 'Add the varieties your factory accepts, using the codes on your cane development records.',
            }}
          />
        </Card>
        <Card>
          <CardHeader
            title="Land area units"
            description="Hectare and acre are standard. Bigha, kattha, dhur and other local units differ between districts, so enter the size used in your area."
            actions={
              canManage && (
                <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setUnit('new')}>
                  Add unit
                </Button>
              )
            }
          />
          <DataTable
            caption="Land area units"
            columns={unitColumns}
            rows={units.data}
            rowKey={(u) => u.id}
            loading={units.isLoading}
            error={units.isError ? ApiError.from(units.error).message : null}
            onRetry={() => units.refetch()}
            empty={{ icon: <Ruler className="size-6" />, title: 'No units' }}
          />
        </Card>
      </div>

      <Drawer open={variety !== null} onClose={() => setVariety(null)} title={variety === 'new' ? 'Add cane variety' : 'Edit cane variety'}>
        {variety !== null && <VarietyForm variety={variety === 'new' ? null : variety} onDone={() => setVariety(null)} />}
      </Drawer>
      <Drawer open={unit !== null} onClose={() => setUnit(null)} title={unit === 'new' ? 'Add area unit' : 'Edit area unit'}>
        {unit !== null && <UnitForm unit={unit === 'new' ? null : unit} onDone={() => setUnit(null)} />}
      </Drawer>
    </>
  )
}

const varietySchema = z.object({
  code: z.string().trim().min(2, 'Enter the variety code, for example Co 0238').max(30, 'Use at most 30 characters'),
  name: z.string().trim().max(120, 'Use at most 120 characters'),
  description: z.string().trim().max(500, 'Use at most 500 characters'),
  is_active: z.boolean(),
})

function VarietyForm({ variety, onDone }: { variety: CaneVariety | null; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveVariety(variety?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<z.infer<typeof varietySchema>>({
    resolver: zodResolver(varietySchema),
    defaultValues: variety
      ? { code: variety.code, name: variety.name === variety.code ? '' : variety.name, description: variety.description, is_active: variety.is_active }
      : { code: '', name: '', description: '', is_active: true },
  })
  const { errors, isSubmitting } = formState
  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync(values)
      toast.success(variety ? 'Variety saved' : 'Variety added', saved.code)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['code', 'name', 'description', 'is_active']))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Cane variety">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="code" label="Variety code" error={errors.code?.message} required>
        <Input id="code" placeholder="Co 0238" invalid={!!errors.code} aria-describedby={describedBy('code', !!errors.code)} {...register('code')} />
      </FormField>
      <FormField id="name" label="Common name" error={errors.name?.message} hint="Optional, for example the name farmers use.">
        <Input id="name" invalid={!!errors.name} aria-describedby={describedBy('name', !!errors.name, true)} {...register('name')} />
      </FormField>
      <FormField id="description" label="Notes" error={errors.description?.message}>
        <Textarea id="description" rows={2} {...register('description')} />
      </FormField>
      <Checkbox label="In use" description="Retire a variety the factory no longer accepts." {...register('is_active')} />
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {variety ? 'Save' : 'Add variety'}
        </Button>
      </DialogFooter>
    </form>
  )
}

const unitSchema = z.object({
  name: z.string().trim().min(2, 'Enter the unit name').max(60, 'Use at most 60 characters'),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z0-9_]{1,19}$/, 'Use 2 to 20 letters, digits or underscores, starting with a letter'),
  hectares_per_unit: z
    .string()
    .trim()
    .refine((v) => v === '' || (/^\d{0,8}(\.\d{1,10})?$/.test(v) && Number(v) > 0), 'Enter a positive number, or leave it blank'),
  is_active: z.boolean(),
})

function UnitForm({ unit, onDone }: { unit: AreaUnit | null; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveAreaUnit(unit?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<z.infer<typeof unitSchema>>({
    resolver: zodResolver(unitSchema),
    defaultValues: unit
      ? { name: unit.name, code: unit.code, hectares_per_unit: unit.hectares_per_unit ? String(Number(unit.hectares_per_unit)) : '', is_active: unit.is_active }
      : { name: '', code: '', hectares_per_unit: '', is_active: true },
  })
  const { errors, isSubmitting } = formState
  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync({ ...values, hectares_per_unit: values.hectares_per_unit || null })
      toast.success(unit ? 'Unit saved' : 'Unit added', saved.name)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['name', 'code', 'hectares_per_unit', 'is_active']))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Area unit">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="unit-name" label="Name" error={errors.name?.message} required>
        <Input id="unit-name" placeholder="Bigha" {...register('name')} />
      </FormField>
      <FormField id="unit-code" label="Code" error={errors.code?.message} hint="Short and unique, for example BIGHA." required>
        <Input id="unit-code" className="font-mono uppercase" aria-describedby={describedBy('unit-code', !!errors.code, true)} {...register('code')} />
      </FormField>
      <FormField
        id="unit-size"
        label="Size of one unit in hectares"
        error={errors.hectares_per_unit?.message}
        hint="Use the official size for your district. Leave blank if it is not fixed; areas in this unit are then not converted to hectares."
      >
        <Input
          id="unit-size"
          inputMode="decimal"
          aria-describedby={describedBy('unit-size', !!errors.hectares_per_unit, true)}
          {...register('hectares_per_unit')}
        />
      </FormField>
      {unit && <Alert tone="info">Changing the size recalculates the hectares of every land record and crop in this unit.</Alert>}
      <Checkbox label="In use" {...register('is_active')} />
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {unit ? 'Save' : 'Add unit'}
        </Button>
      </DialogFooter>
    </form>
  )
}
