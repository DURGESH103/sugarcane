import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleCheck, Sprout } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Alert, Button, Card, CardBody, Checkbox, FormField, Input, PageHeader, Select, Skeleton, Textarea, describedBy } from '@/components/ui'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import type { PickedFarmer } from '@/features/farmers/picked'
import { STATUS_LABELS } from '@/features/farmers/constants'
import { useCrops, useVarieties } from '@/features/land/api'
import { CropStatusBadge } from '@/features/land/components/CropStatusBadge'
import { formatArea } from '@/features/land/constants'
import type { Crop } from '@/features/land/types'
import { useActiveSeason } from '@/features/seasons/api'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { maskMobile } from '@/lib/format'
import { useCreateDelivery } from '../api'
import { displayRegistration, newRequestId } from '../constants'
import { VehiclePicker } from '../components/VehiclePicker'
import { deliveryExtrasSchema } from '../schemas'
import type { Vehicle } from '../types'

const STEPS = ['Farmer', 'Cane', 'Vehicle', 'Check'] as const
type Step = 0 | 1 | 2 | 3

/** Server field → the step where it is entered, so errors take the user back to the right place. */
const FIELD_STEP: Record<string, Step> = {
  farmer: 0,
  crop: 1,
  variety: 1,
  vehicle: 2,
  transporter: 2,
  driver_name: 2,
  driver_mobile: 2,
  slip_number: 2,
  season: 0,
}

/**
 * Simplified delivery entry for phones and tablets at the gate: one question per screen,
 * large touch targets, and a request id that makes a double tap or a retry harmless.
 */
export function NewDeliveryPage() {
  const navigate = useNavigate()
  const { season, isLoading: seasonLoading } = useActiveSeason()
  const [step, setStep] = useState<Step>(0)
  const [requestId] = useState(newRequestId)
  const [farmer, setFarmer] = useState<PickedFarmer | null>(null)
  const [crop, setCrop] = useState<Crop | null>(null)
  const [noCrop, setNoCrop] = useState(false)
  const [variety, setVariety] = useState('')
  const [vehicle, setVehicle] = useState<Vehicle | null>(null)
  const [arrivedNow, setArrivedNow] = useState(true)
  const [extras, setExtras] = useState({ driver_name: '', driver_mobile: '', slip_number: '', remarks: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const create = useCreateDelivery()

  const crops = useCrops({ farmer: farmer?.id, season: season?.id, status: 'REGISTERED,HARVESTING', page_size: 50 }, !!farmer && !!season)
  const varieties = useVarieties()

  const next = () => {
    const problems: Record<string, string> = {}
    if (step === 0 && !farmer) problems.farmer = 'Choose the farmer.'
    if (step === 1 && !crop && !(noCrop && variety))
      problems.variety = crop || noCrop ? 'Choose the cane variety.' : 'Choose the crop, or the variety if the crop is not registered.'
    if (step === 2) {
      const parsed = deliveryExtrasSchema.safeParse(extras)
      if (!parsed.success) for (const issue of parsed.error.issues) problems[String(issue.path[0])] = issue.message
      if (arrivedNow && !vehicle) problems.vehicle = 'Choose the vehicle to record its arrival.'
    }
    setErrors(problems)
    if (Object.keys(problems).length === 0) setStep((s) => Math.min(3, s + 1) as Step)
  }

  const submit = async () => {
    setSubmitError(null)
    const parsed = deliveryExtrasSchema.parse(extras)
    try {
      const delivery = await create.mutateAsync({
        farmer: farmer!.id,
        crop: crop?.id ?? null,
        variety: crop ? null : Number(variety),
        vehicle: vehicle?.id ?? null,
        record_arrival: !!vehicle && arrivedNow,
        client_request_id: requestId,
        ...parsed,
      })
      navigate(`/deliveries/${delivery.id}?created=1`, { replace: true })
    } catch (error) {
      const apiError = ApiError.from(error)
      const fieldErrors = Object.fromEntries(Object.entries(apiError.fields).map(([k, v]) => [k, v[0]!]))
      setErrors(fieldErrors)
      setSubmitError(apiError.message)
      const firstStep = Object.keys(fieldErrors)
        .map((k) => FIELD_STEP[k])
        .filter((s): s is Step => s !== undefined)
        .sort()[0]
      if (firstStep !== undefined && firstStep < 3) setStep(firstStep)
    }
  }

  if (seasonLoading) return <Skeleton className="h-40 w-full" />
  if (!season) {
    return (
      <>
        <PageHeader title="New delivery" breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'New' }]} />
        <Alert tone="warning" title="No season is active">
          Deliveries belong to the active crushing season. A factory manager must open the season under Administration → Seasons.
        </Alert>
      </>
    )
  }

  const selectedVariety = crop?.variety ?? varieties.data?.find((v) => String(v.id) === variety)

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="New delivery"
        description={`Season ${season.name}`}
        breadcrumbs={[{ label: 'Deliveries', to: '/deliveries' }, { label: 'New delivery' }]}
      />

      <ol className="mb-5 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => setStep(i as Step)}
              className={cn(
                'flex w-full flex-col items-center gap-1 rounded-lg py-2 text-xs font-medium',
                i === step ? 'text-brand-800' : i < step ? 'text-slate-700 hover:bg-slate-100' : 'text-slate-400',
              )}
            >
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full text-sm',
                  i === step ? 'bg-brand-700 text-white' : i < step ? 'bg-brand-100 text-brand-800' : 'bg-slate-100 text-slate-500',
                )}
              >
                {i < step ? <Check className="size-4" aria-hidden="true" /> : i + 1}
              </span>
              {label}
            </button>
          </li>
        ))}
      </ol>

      <Card>
        <CardBody className="space-y-5 py-5">
          {step === 0 && (
            <section aria-labelledby="step-farmer" className="space-y-3">
              <h2 id="step-farmer" className="text-base font-semibold text-slate-900">
                Whose cane is it?
              </h2>
              <FarmerPicker
                id="delivery-farmer"
                size="lg"
                autoFocus
                value={farmer}
                invalid={!!errors.farmer}
                onChange={(f) => {
                  setFarmer(f)
                  setCrop(null)
                  setNoCrop(false)
                  setErrors({})
                }}
                disabledReason={(f) => (f.status === 'APPROVED' ? null : `${STATUS_LABELS[f.status]}: cane cannot be accepted`)}
              />
              {errors.farmer && <FieldError message={errors.farmer} />}
            </section>
          )}

          {step === 1 && farmer && (
            <section aria-labelledby="step-cane" className="space-y-3">
              <h2 id="step-cane" className="text-base font-semibold text-slate-900">
                Which crop is it from?
              </h2>
              {crops.isLoading ? (
                <Skeleton className="h-16 w-full" />
              ) : (
                <div role="radiogroup" aria-label="Registered crops" className="space-y-2">
                  {crops.data?.items.map((c) => (
                    <ChoiceCard
                      key={c.id}
                      selected={crop?.id === c.id}
                      onSelect={() => {
                        setCrop(c)
                        setNoCrop(false)
                        setErrors({})
                      }}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{c.variety.code}</span>
                        <CropStatusBadge status={c.status} />
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-600">
                        Survey {c.land.survey_number}, {c.land.village_name} · {formatArea(c.planted_area, c.land.area_unit.name)}
                      </span>
                      <span className="block font-mono text-xs text-slate-500">{c.registration_number}</span>
                    </ChoiceCard>
                  ))}
                  {crops.data?.items.length === 0 && (
                    <p className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                      <Sprout className="size-4" aria-hidden="true" /> No registered crop of {farmer.full_name} in {season.name}.
                    </p>
                  )}
                  <ChoiceCard
                    selected={noCrop}
                    onSelect={() => {
                      setNoCrop(true)
                      setCrop(null)
                    }}
                  >
                    <span className="font-medium text-slate-900">Crop not registered</span>
                    <span className="block text-sm text-slate-600">Choose the variety instead.</span>
                  </ChoiceCard>
                </div>
              )}
              {noCrop && (
                <FormField id="delivery-variety" label="Cane variety" error={errors.variety} required>
                  <Select
                    id="delivery-variety"
                    className="h-12 text-base"
                    value={variety}
                    invalid={!!errors.variety}
                    onChange={(e) => setVariety(e.target.value)}
                  >
                    <option value="">Choose…</option>
                    {varieties.data?.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code === v.name ? v.code : `${v.code} — ${v.name}`}
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}
              {!noCrop && errors.variety && <FieldError message={errors.variety} />}
              {errors.crop && <FieldError message={errors.crop} />}
            </section>
          )}

          {step === 2 && (
            <section aria-labelledby="step-vehicle" className="space-y-4">
              <h2 id="step-vehicle" className="text-base font-semibold text-slate-900">
                Which vehicle brings it?
              </h2>
              <VehiclePicker id="delivery-vehicle" size="lg" value={vehicle} onChange={setVehicle} />
              {errors.vehicle && <FieldError message={errors.vehicle} />}
              {vehicle && (
                <div className="rounded-lg bg-slate-50 p-3">
                  <Checkbox
                    label="The vehicle is at the factory now"
                    description="Records its arrival with the current time. Leave unticked to register the delivery in advance."
                    checked={arrivedNow}
                    onChange={(e) => setArrivedNow(e.target.checked)}
                  />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="driver_name" label="Driver name" error={errors.driver_name}>
                  <Input id="driver_name" inputSize="lg" value={extras.driver_name} onChange={(e) => setExtras({ ...extras, driver_name: e.target.value })} />
                </FormField>
                <FormField id="driver_mobile" label="Driver mobile" error={errors.driver_mobile}>
                  <Input
                    id="driver_mobile"
                    inputSize="lg"
                    type="tel"
                    inputMode="numeric"
                    invalid={!!errors.driver_mobile}
                    aria-describedby={describedBy('driver_mobile', !!errors.driver_mobile)}
                    value={extras.driver_mobile}
                    onChange={(e) => setExtras({ ...extras, driver_mobile: e.target.value })}
                  />
                </FormField>
              </div>
              <FormField
                id="slip_number"
                label="Slip / permit number"
                error={errors.slip_number}
                hint="The number on the factory's paper slip, if there is one."
              >
                <Input
                  id="slip_number"
                  inputSize="lg"
                  className="font-mono uppercase"
                  autoCapitalize="characters"
                  invalid={!!errors.slip_number}
                  aria-describedby={describedBy('slip_number', !!errors.slip_number, true)}
                  value={extras.slip_number}
                  onChange={(e) => setExtras({ ...extras, slip_number: e.target.value })}
                />
              </FormField>
              <FormField id="delivery-remarks" label="Remarks" error={errors.remarks}>
                <Textarea id="delivery-remarks" rows={2} value={extras.remarks} onChange={(e) => setExtras({ ...extras, remarks: e.target.value })} />
              </FormField>
            </section>
          )}

          {step === 3 && farmer && (
            <section aria-labelledby="step-check" className="space-y-4">
              <h2 id="step-check" className="text-base font-semibold text-slate-900">
                Check and save
              </h2>
              {submitError && <Alert tone="danger">{submitError}</Alert>}
              <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                <Row
                  label="Farmer"
                  value={`${farmer.full_name} (${farmer.farmer_code ?? farmer.application_ref})`}
                  sub={`${farmer.village_name} · ${maskMobile(farmer.mobile)}`}
                  onEdit={() => setStep(0)}
                />
                <Row
                  label="Cane"
                  value={selectedVariety ? selectedVariety.code : '—'}
                  sub={crop ? `Crop ${crop.registration_number}, survey ${crop.land.survey_number}` : 'Crop not registered'}
                  onEdit={() => setStep(1)}
                />
                <Row
                  label="Vehicle"
                  value={vehicle ? displayRegistration(vehicle.registration_number) : 'Not assigned yet'}
                  sub={vehicle ? (arrivedNow ? 'Arrival recorded now' : 'Arrival recorded later') : 'Assign it before the vehicle reaches the gate'}
                  onEdit={() => setStep(2)}
                />
                {(extras.slip_number || extras.driver_name) && (
                  <Row label="Slip / driver" value={extras.slip_number.toUpperCase() || '—'} sub={extras.driver_name || undefined} onEdit={() => setStep(2)} />
                )}
              </dl>
              <p className="text-xs text-slate-500">The weight is recorded at the weighbridge. Saving twice cannot create a second delivery.</p>
            </section>
          )}
        </CardBody>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex gap-3 border-t border-slate-200 bg-canvas/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        {step > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            icon={<ArrowLeft className="size-5" />}
            onClick={() => setStep((s) => (s - 1) as Step)}
            disabled={create.isPending}
          >
            Back
          </Button>
        ) : (
          <Link to="/deliveries" className="inline-flex h-12 items-center rounded-lg px-4 text-sm font-medium text-slate-600 hover:bg-slate-100">
            Cancel
          </Link>
        )}
        {step < 3 ? (
          <Button type="button" size="lg" className="flex-1" onClick={next}>
            Continue <ArrowRight className="size-5" aria-hidden="true" />
          </Button>
        ) : (
          <Button type="button" size="lg" className="flex-1" icon={<CircleCheck className="size-5" />} loading={create.isPending} onClick={submit}>
            Save delivery
          </Button>
        )}
      </div>
    </div>
  )
}

function ChoiceCard({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors',
        selected ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-100' : 'border-slate-200 hover:bg-slate-50',
      )}
    >
      <span
        className={cn(
          'mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
          selected ? 'border-brand-600 bg-brand-600' : 'border-slate-300',
        )}
        aria-hidden="true"
      >
        {selected && <span className="size-2 rounded-full bg-white" />}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  )
}

function Row({ label, value, sub, onEdit }: { label: string; value: string; sub?: string; onEdit: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="font-medium text-slate-900">{value}</dd>
        {sub && <dd className="text-xs text-slate-500">{sub}</dd>}
      </div>
      <Button type="button" variant="link" size="sm" onClick={onEdit}>
        Change
      </Button>
    </div>
  )
}

function FieldError({ message }: { message: string }) {
  return (
    <p className="text-sm text-red-600" role="alert">
      {message}
    </p>
  )
}
