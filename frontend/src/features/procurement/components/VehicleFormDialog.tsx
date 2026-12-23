import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import type { z } from 'zod'
import { Alert, Button, Checkbox, FormField, Input, Modal, Select, Textarea, describedBy, useToast } from '@/components/ui'
import { applyServerErrors } from '@/lib/forms'
import { useSaveVehicle, useTransporters } from '../api'
import { VEHICLE_TYPE_LABELS, normalizeRegistration } from '../constants'
import { vehicleSchema } from '../schemas'
import type { Vehicle, VehicleType } from '../types'

type VehicleValues = z.input<typeof vehicleSchema>
const FIELDS = ['registration_number', 'vehicle_type', 'transporter', 'owner_name', 'remarks', 'is_active'] as const

export function VehicleFormDialog({
  open,
  onClose,
  vehicle,
  initialNumber = '',
  onSaved,
}: {
  open: boolean
  onClose: () => void
  vehicle?: Vehicle | null
  initialNumber?: string
  onSaved?: (vehicle: Vehicle) => void
}) {
  return (
    <Modal open={open} onClose={onClose} title={vehicle ? `Edit vehicle ${vehicle.registration_number}` : 'Register vehicle'}>
      {open && <VehicleForm vehicle={vehicle ?? null} initialNumber={initialNumber} onDone={onClose} onSaved={onSaved} />}
    </Modal>
  )
}

function VehicleForm({
  vehicle,
  initialNumber,
  onDone,
  onSaved,
}: {
  vehicle: Vehicle | null
  initialNumber: string
  onDone: () => void
  onSaved?: (v: Vehicle) => void
}) {
  const toast = useToast()
  const save = useSaveVehicle(vehicle?.id)
  const transporters = useTransporters({ page_size: 100 })
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<VehicleValues, unknown, z.output<typeof vehicleSchema>>({
    resolver: zodResolver(vehicleSchema),
    defaultValues: vehicle
      ? {
          registration_number: vehicle.registration_number,
          vehicle_type: vehicle.vehicle_type,
          transporter: vehicle.transporter ? String(vehicle.transporter.id) : '',
          owner_name: vehicle.owner_name,
          remarks: vehicle.remarks,
          is_active: vehicle.is_active,
        }
      : {
          registration_number: normalizeRegistration(initialNumber),
          vehicle_type: '' as VehicleType,
          transporter: '',
          owner_name: '',
          remarks: '',
          is_active: true,
        },
  })
  const { errors, isSubmitting } = formState

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync({ ...values, transporter: values.transporter ? Number(values.transporter) : null })
      toast.success(vehicle ? 'Vehicle saved' : 'Vehicle registered', saved.registration_number)
      onSaved?.(saved)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  const transporterOptions = [...(transporters.data?.items ?? [])]
  if (vehicle?.transporter && !transporterOptions.some((t) => t.id === vehicle.transporter!.id)) {
    transporterOptions.push({ ...vehicle.transporter, address: '', remarks: '', is_active: false, vehicle_count: 0, created_at: '', updated_at: '' })
  }

  return (
    <form
      onSubmit={(e) => {
        e.stopPropagation() // may be opened from inside another form
        return onSubmit(e)
      }}
      noValidate
      className="space-y-5"
      aria-label="Vehicle"
    >
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField
        id="registration_number"
        label="Registration number"
        error={errors.registration_number?.message}
        hint="Spaces and dashes are removed."
        required
      >
        <Input
          id="registration_number"
          className="font-mono uppercase"
          autoCapitalize="characters"
          autoComplete="off"
          data-autofocus
          invalid={!!errors.registration_number}
          aria-describedby={describedBy('registration_number', !!errors.registration_number, true)}
          {...register('registration_number')}
        />
      </FormField>
      <FormField id="vehicle_type" label="Type" error={errors.vehicle_type?.message} required>
        <Select id="vehicle_type" invalid={!!errors.vehicle_type} {...register('vehicle_type')}>
          <option value="">Choose…</option>
          {(Object.keys(VEHICLE_TYPE_LABELS) as VehicleType[]).map((t) => (
            <option key={t} value={t}>
              {VEHICLE_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="transporter" label="Transporter" error={errors.transporter?.message} hint="Leave empty for a farmer's own vehicle.">
        <Select id="transporter" aria-describedby={describedBy('transporter', !!errors.transporter, true)} {...register('transporter')}>
          <option value="">No transporter</option>
          {transporterOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.mobile ? ` (${t.mobile})` : ''}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="owner_name" label="Owner name" error={errors.owner_name?.message}>
        <Input id="owner_name" {...register('owner_name')} />
      </FormField>
      <FormField id="vehicle-remarks" label="Remarks" error={errors.remarks?.message}>
        <Textarea id="vehicle-remarks" rows={2} {...register('remarks')} />
      </FormField>
      {vehicle && <Checkbox label="In use" description="Vehicles not in use cannot be assigned to deliveries." {...register('is_active')} />}
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {vehicle ? 'Save vehicle' : 'Register vehicle'}
        </Button>
      </div>
    </form>
  )
}
