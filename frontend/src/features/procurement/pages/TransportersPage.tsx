import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Pencil, Plus, Warehouse } from 'lucide-react'
import { Link } from 'react-router'
import { z } from 'zod'
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  DialogFooter,
  Drawer,
  FormField,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Textarea,
  describedBy,
  useToast,
  type Column,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { maskMobile } from '@/lib/format'
import { applyServerErrors } from '@/lib/forms'
import { useUrlFilters } from '@/lib/useUrlFilters'
import { useSaveTransporter, useTransporters } from '../api'
import { optionalMobile } from '../schemas'
import type { Transporter } from '../types'

const KEYS = ['search', 'state'] as const

export function TransportersPage() {
  const { hasPermission } = useAuth()
  const canManage = hasPermission(PERMISSIONS.VEHICLES_MANAGE)
  const f = useUrlFilters(KEYS)
  const query = useTransporters({ ...f.query, page: f.page, page_size: 20 })
  const [editing, setEditing] = useState<Transporter | 'new' | null>(null)

  const columns: Column<Transporter>[] = [
    {
      key: 'name',
      header: 'Transporter',
      cell: (t) => (
        <div>
          <p className="font-medium text-slate-900">{t.name}</p>
          {t.address && <p className="text-xs text-slate-500">{t.address}</p>}
        </div>
      ),
    },
    { key: 'mobile', header: 'Mobile', cell: (t) => (t.mobile ? maskMobile(t.mobile) : '—') },
    {
      key: 'vehicles',
      header: 'Vehicles',
      cell: (t) => (
        <Link to={`/deliveries/vehicles?transporter=${t.id}`} className="text-brand-700 hover:underline">
          {t.vehicle_count}
        </Link>
      ),
    },
    { key: 'state', header: 'In use', cell: (t) => (t.is_active ? <Badge tone="success">Yes</Badge> : <Badge tone="neutral">No</Badge>) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (t) => (
        <div className="flex justify-end gap-2">
          <Link to={`/deliveries/list?transporter=${t.id}`} className="inline-flex h-9 items-center px-2 text-sm text-slate-600 hover:text-brand-700">
            Deliveries
          </Link>
          {canManage && (
            <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(t)}>
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Transporters"
        description="Contractors whose vehicles carry cane to the factory."
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'Transporters' }]}
        actions={
          canManage && (
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Add transporter
            </Button>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_180px]">
          <SearchInput label="Search transporters" placeholder="Name or mobile" value={f.search} onChange={f.setSearch} />
          <Select aria-label="In use" value={f.values.state} onChange={(e) => f.set({ state: e.target.value })}>
            <option value="">In use</option>
            <option value="inactive">Not in use</option>
            <option value="all">All</option>
          </Select>
        </div>
        <DataTable
          caption="Transporters"
          columns={columns}
          rows={query.data?.items}
          rowKey={(t) => t.id}
          loading={query.isLoading}
          error={query.isError ? ApiError.from(query.error).message : null}
          onRetry={() => query.refetch()}
          empty={{ icon: <Warehouse className="size-6" />, title: 'No transporters yet' }}
        />
        <Pagination meta={query.data?.pagination} onPageChange={(page) => f.set({ page: String(page) })} disabled={query.isFetching} />
      </Card>
      <Drawer open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add transporter' : 'Edit transporter'}>
        {editing !== null && <TransporterForm transporter={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      </Drawer>
    </>
  )
}

const schema = z.object({
  name: z.string().trim().min(2, "Enter the transporter's name").max(150, 'Use at most 150 characters'),
  mobile: optionalMobile,
  address: z.string().trim().max(255, 'Use at most 255 characters'),
  remarks: z.string().trim().max(500, 'Use at most 500 characters'),
  is_active: z.boolean(),
})

function TransporterForm({ transporter, onDone }: { transporter: Transporter | null; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveTransporter(transporter?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: transporter
      ? { name: transporter.name, mobile: transporter.mobile, address: transporter.address, remarks: transporter.remarks, is_active: transporter.is_active }
      : { name: '', mobile: '', address: '', remarks: '', is_active: true },
  })
  const { errors, isSubmitting } = formState
  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync(values)
      toast.success(transporter ? 'Transporter saved' : 'Transporter added', saved.name)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['name', 'mobile', 'address', 'remarks', 'is_active']))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Transporter">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="t-name" label="Name" error={errors.name?.message} required>
        <Input id="t-name" invalid={!!errors.name} aria-describedby={describedBy('t-name', !!errors.name)} {...register('name')} />
      </FormField>
      <FormField id="t-mobile" label="Mobile" error={errors.mobile?.message}>
        <Input id="t-mobile" type="tel" inputMode="numeric" invalid={!!errors.mobile} {...register('mobile')} />
      </FormField>
      <FormField id="t-address" label="Address" error={errors.address?.message}>
        <Input id="t-address" {...register('address')} />
      </FormField>
      <FormField id="t-remarks" label="Remarks" error={errors.remarks?.message}>
        <Textarea id="t-remarks" rows={2} {...register('remarks')} />
      </FormField>
      {transporter && <Checkbox label="In use" {...register('is_active')} />}
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {transporter ? 'Save' : 'Add transporter'}
        </Button>
      </DialogFooter>
    </form>
  )
}
