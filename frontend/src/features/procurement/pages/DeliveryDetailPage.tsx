import { useState } from 'react'
import { CircleCheck, MapPinCheck, Pencil, Printer, Truck, XCircle } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  FormField,
  Input,
  Modal,
  PageHeader,
  ReasonDialog,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { FarmerStatusBadge } from '@/features/farmers/components/FarmerStatusBadge'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime, maskMobile } from '@/lib/format'
import { printReceipt, useDelivery, useDeliveryAction, useUpdateDelivery } from '../api'
import { displayRegistration, formatQuintals } from '../constants'
import { DeliveryStatusBadge, WeighmentBadge } from '../components/DeliveryStatusBadge'
import { VehiclePicker } from '../components/VehiclePicker'
import { deliveryExtrasSchema } from '../schemas'
import type { DeliveryDetail, Vehicle } from '../types'

export function DeliveryDetailPage() {
  const id = Number(useParams().id)
  const delivery = useDelivery(id)
  if (delivery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  if (delivery.isError || !delivery.data) return <ErrorState message={ApiError.from(delivery.error).message} onRetry={() => delivery.refetch()} />
  return <DeliveryView delivery={delivery.data} />
}

type Dialog = 'vehicle' | 'edit' | 'reject' | 'cancel' | null

function DeliveryView({ delivery }: { delivery: DeliveryDetail }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const justCreated = params.get('created') === '1'
  const action = useDeliveryAction(delivery.id)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [printing, setPrinting] = useState(false)
  const canUpdate = hasPermission(PERMISSIONS.DELIVERIES_UPDATE)
  const canCancel = hasPermission(PERMISSIONS.DELIVERIES_CANCEL)
  const open = delivery.status === 'REGISTERED' || delivery.status === 'ARRIVED'
  const gateEditable = open && delivery.weighment_status === 'PENDING'

  const arrive = async () => {
    try {
      const saved = await action.mutateAsync({ action: 'arrive', body: {} })
      toast.success('Arrival recorded', `${saved.delivery_number} at ${formatDateTime(saved.arrived_at)}`)
    } catch (error) {
      toast.error('Arrival not recorded', ApiError.from(error).message)
    }
  }

  const print = async () => {
    setPrinting(true)
    try {
      const receipt = await printReceipt(delivery.id)
      navigate(`/deliveries/${delivery.id}/receipt`, { state: { receipt } })
    } catch (error) {
      toast.error('Could not prepare the receipt', ApiError.from(error).message)
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={delivery.delivery_number}
        description={`${delivery.farmer.full_name} · ${delivery.season.name}`}
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'All deliveries', to: '/deliveries/list' }, { label: delivery.delivery_number }]}
        actions={
          <>
            {delivery.status !== 'CANCELLED' && (
              <Button variant="outline" icon={<Printer className="size-4" />} loading={printing} onClick={print}>
                {delivery.receipt_print_count ? 'Reprint receipt' : 'Print receipt'}
              </Button>
            )}
            {canUpdate && gateEditable && (
              <Button variant="outline" icon={<Pencil className="size-4" />} onClick={() => setDialog('edit')}>
                Edit details
              </Button>
            )}
          </>
        }
      />

      {justCreated && (
        <Alert tone="success" title="Delivery saved">
          <span className="flex flex-wrap items-center gap-x-3">
            {delivery.delivery_number} is {delivery.status_label.toLowerCase()}.
            <button type="button" className="font-medium underline" onClick={() => setParams({}, { replace: true })}>
              Dismiss
            </button>
            <Link to="/deliveries/new" className="font-medium underline">
              Register another
            </Link>
          </span>
        </Alert>
      )}
      {delivery.status_reason && (delivery.status === 'REJECTED' || delivery.status === 'CANCELLED') && (
        <Alert tone={delivery.status === 'REJECTED' ? 'danger' : 'warning'} title={delivery.status === 'REJECTED' ? 'Rejected' : 'Cancelled'}>
          {delivery.status_reason}
        </Alert>
      )}

      {/* The gate's next step, large enough to tap with gloves on. */}
      {canUpdate && open && (
        <Card>
          <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-900">
                {delivery.status === 'REGISTERED'
                  ? delivery.vehicle
                    ? 'Waiting for the vehicle to arrive'
                    : 'No vehicle assigned yet'
                  : 'At the factory, waiting for weighment'}
              </p>
              <p className="text-xs text-slate-500">
                {delivery.status === 'REGISTERED'
                  ? 'Record the arrival when the vehicle reaches the gate.'
                  : 'The weighbridge records the weight and accepts the cane.'}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              {gateEditable && (
                <Button variant="outline" size="lg" icon={<Truck className="size-5" />} onClick={() => setDialog('vehicle')}>
                  {delivery.vehicle ? 'Change vehicle' : 'Assign vehicle'}
                </Button>
              )}
              {delivery.status === 'REGISTERED' && (
                <Button size="lg" icon={<MapPinCheck className="size-5" />} loading={action.isPending} disabled={!delivery.vehicle} onClick={arrive}>
                  Record arrival
                </Button>
              )}
              {delivery.status === 'ARRIVED' && gateEditable && (
                <Button variant="danger" size="lg" icon={<XCircle className="size-5" />} onClick={() => setDialog('reject')}>
                  Reject
                </Button>
              )}
            </div>
          </CardBody>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Delivery" actions={<DeliveryStatusBadge status={delivery.status} />} />
          <CardBody>
            <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
              <Field label="Delivery date" value={formatDate(delivery.delivery_date)} />
              <Field label="Arrival time" value={delivery.arrived_at ? formatDateTime(delivery.arrived_at) : 'Not arrived'} />
              <Field
                label="Cane variety"
                value={`${delivery.variety.code}${delivery.variety.name !== delivery.variety.code ? ` (${delivery.variety.name})` : ''}`}
              />
              <Field
                label="Crop"
                value={
                  delivery.crop ? (
                    <Link to={`/land/crops?search=${delivery.crop.registration_number}`} className="text-brand-700 hover:underline">
                      {delivery.crop.registration_number} · survey {delivery.crop.survey_number}, {delivery.crop.village_name}
                    </Link>
                  ) : (
                    'Not registered'
                  )
                }
              />
              <Field
                label="Vehicle"
                value={
                  delivery.vehicle ? `${displayRegistration(delivery.vehicle.registration_number)} · ${delivery.vehicle.vehicle_type_label}` : 'Not assigned'
                }
              />
              <Field
                label="Transporter"
                value={
                  delivery.transporter
                    ? `${delivery.transporter.name}${delivery.transporter.mobile ? `, ${maskMobile(delivery.transporter.mobile)}` : ''}`
                    : '—'
                }
              />
              <Field
                label="Driver"
                value={[delivery.driver_name, delivery.driver_mobile && maskMobile(delivery.driver_mobile)].filter(Boolean).join(', ') || '—'}
              />
              <Field label="Slip number" value={delivery.slip_number || '—'} />
              <Field label="Weighment" value={<WeighmentBadge status={delivery.weighment_status} />} />
              <Field label="Accepted weight" value={delivery.accepted_weight_kg ? formatQuintals(delivery.accepted_weight_kg) : 'After weighment'} />
              {delivery.remarks && <Field className="sm:col-span-2" label="Remarks" value={delivery.remarks} />}
            </dl>
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Farmer" />
            <CardBody className="space-y-2 text-sm">
              <Link to={`/farmers/${delivery.farmer.id}`} className="block font-medium text-slate-900 hover:text-brand-700">
                {delivery.farmer.full_name}
              </Link>
              <p className="font-mono text-xs text-slate-500">{delivery.farmer.farmer_code}</p>
              <p className="text-slate-600">{delivery.farmer.village_name}</p>
              <FarmerStatusBadge status={delivery.farmer.status} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Timeline" />
            <CardBody>
              <ol className="space-y-4">
                {delivery.events.map((e) => (
                  <li key={e.id} className="relative pl-6">
                    <span className="absolute top-1.5 left-0 size-2.5 rounded-full bg-brand-500 ring-4 ring-brand-50" aria-hidden="true" />
                    <p className="text-sm font-medium text-slate-900">{e.event_label}</p>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(e.created_at)} · {e.actor_label}
                    </p>
                    {e.remarks && <p className="mt-0.5 text-xs text-slate-600">{e.remarks}</p>}
                  </li>
                ))}
              </ol>
              {canCancel && gateEditable && (
                <Button variant="ghost" size="sm" className="mt-4 text-red-700 hover:bg-red-50" onClick={() => setDialog('cancel')}>
                  Cancel delivery
                </Button>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <AssignVehicleDialog open={dialog === 'vehicle'} delivery={delivery} onClose={() => setDialog(null)} />
      <EditDetailsDialog open={dialog === 'edit'} delivery={delivery} onClose={() => setDialog(null)} />
      <ReasonDialog
        open={dialog === 'reject'}
        onClose={() => setDialog(null)}
        title="Reject delivery"
        description="The cane is not taken in and the vehicle is released. The reason is shown to the farmer."
        requireText
        tone="danger"
        confirmLabel="Reject delivery"
        onConfirm={async (reason) => {
          await action.mutateAsync({ action: 'reject', body: { reason } })
          toast.success(`${delivery.delivery_number} rejected`)
        }}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        title="Cancel delivery"
        description="Use this for a delivery entered by mistake or a vehicle that will not come. It stays in the history."
        requireText
        tone="danger"
        confirmLabel="Cancel delivery"
        onConfirm={async (reason) => {
          await action.mutateAsync({ action: 'cancel', body: { reason } })
          toast.success(`${delivery.delivery_number} cancelled`)
        }}
      />
    </div>
  )
}

function Field({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value}</dd>
    </div>
  )
}

function AssignVehicleDialog({ open, delivery, onClose }: { open: boolean; delivery: DeliveryDetail; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={delivery.vehicle ? 'Change vehicle' : 'Assign vehicle'} size="md">
      {open && <AssignVehicleForm delivery={delivery} onClose={onClose} />}
    </Modal>
  )
}

function AssignVehicleForm({ delivery, onClose }: { delivery: DeliveryDetail; onClose: () => void }) {
  const toast = useToast()
  const action = useDeliveryAction(delivery.id)
  const [vehicle, setVehicle] = useState<Vehicle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    if (!vehicle) return setError('Choose the vehicle.')
    try {
      await action.mutateAsync({ action: 'assign-vehicle', body: { vehicle: vehicle.id } })
      toast.success('Vehicle assigned', vehicle.registration_number)
      onClose()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }
  return (
    <div className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <VehiclePicker id="assign-vehicle" value={vehicle} onChange={setVehicle} allowBusy={delivery.delivery_number} />
      <p className="text-xs text-slate-500">The transporter is taken from the vehicle's record.</p>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button icon={<CircleCheck className="size-4" />} loading={action.isPending} onClick={submit}>
          Assign
        </Button>
      </div>
    </div>
  )
}

function EditDetailsDialog({ open, delivery, onClose }: { open: boolean; delivery: DeliveryDetail; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Edit delivery details" size="md">
      {open && <EditDetailsForm delivery={delivery} onClose={onClose} />}
    </Modal>
  )
}

function EditDetailsForm({ delivery, onClose }: { delivery: DeliveryDetail; onClose: () => void }) {
  const toast = useToast()
  const update = useUpdateDelivery(delivery.id)
  const [values, setValues] = useState({
    driver_name: delivery.driver_name,
    driver_mobile: delivery.driver_mobile,
    slip_number: delivery.slip_number,
    remarks: delivery.remarks,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = deliveryExtrasSchema.safeParse(values)
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])))
      return
    }
    setErrors({})
    try {
      await update.mutateAsync(parsed.data)
      toast.success('Delivery details saved')
      onClose()
    } catch (err) {
      const apiError = ApiError.from(err)
      setErrors(Object.fromEntries(Object.entries(apiError.fields).map(([k, v]) => [k, v[0]!])))
      setFormError(apiError.message)
    }
  }

  const set = (key: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues({ ...values, [key]: e.target.value })
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="edit-slip" label="Slip / permit number" error={errors.slip_number}>
        <Input id="edit-slip" className="font-mono uppercase" value={values.slip_number} onChange={set('slip_number')} invalid={!!errors.slip_number} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="edit-driver" label="Driver name" error={errors.driver_name}>
          <Input id="edit-driver" value={values.driver_name} onChange={set('driver_name')} />
        </FormField>
        <FormField id="edit-driver-mobile" label="Driver mobile" error={errors.driver_mobile}>
          <Input
            id="edit-driver-mobile"
            type="tel"
            inputMode="numeric"
            value={values.driver_mobile}
            onChange={set('driver_mobile')}
            invalid={!!errors.driver_mobile}
          />
        </FormField>
      </div>
      <FormField id="edit-remarks" label="Remarks" error={errors.remarks}>
        <Textarea id="edit-remarks" rows={2} value={values.remarks} onChange={set('remarks')} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={update.isPending}>
          Save
        </Button>
      </div>
    </form>
  )
}
