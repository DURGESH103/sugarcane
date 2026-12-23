import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { z } from 'zod'
import { Alert, Button, Card, CardBody, ErrorState, FormField, Input, PageHeader, Select, Skeleton, Textarea, describedBy, useToast } from '@/components/ui'
import { useFarmer } from '@/features/farmers/api'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import { toPicked, type PickedFarmer } from '@/features/farmers/picked'
import { VillagePicker } from '@/features/locations/components/VillagePicker'
import type { LocationSummary } from '@/features/locations/types'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { useAreaUnits, useLandRecord, useSaveLand } from '../api'
import { IRRIGATION_LABELS } from '../constants'
import { landSchema, type LandValues } from '../schemas'
import type { IrrigationType, LandDetail } from '../types'

const FIELDS = ['village', 'survey_number', 'khata_number', 'area', 'area_unit', 'irrigation_type', 'remarks'] as const

export function NewLandPage() {
  const [params] = useSearchParams()
  const farmerId = Number(params.get('farmer') ?? 0)
  const farmer = useFarmer(farmerId)
  if (farmerId && farmer.isLoading) return <FormSkeleton title="Add land" />
  const preset = farmer.data && farmer.data.status !== 'REJECTED' ? farmer.data : null
  return (
    <LandForm
      key={preset?.id ?? 0}
      land={null}
      initialFarmer={
        preset
          ? toPicked({
              ...preset,
              village_name: preset.location.village_name,
            })
          : null
      }
      initialLocation={preset?.location ?? null}
    />
  )
}

export function EditLandPage() {
  const id = Number(useParams().id)
  const land = useLandRecord(id)
  if (land.isLoading) return <FormSkeleton title="Edit land" />
  if (land.isError || !land.data) return <ErrorState message={ApiError.from(land.error).message} onRetry={() => land.refetch()} />
  return <LandForm land={land.data} initialFarmer={null} initialLocation={land.data.location} />
}

function FormSkeleton({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card>
        <CardBody className="space-y-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-10 w-1/2" />
        </CardBody>
      </Card>
    </>
  )
}

function LandForm({
  land,
  initialFarmer,
  initialLocation,
}: {
  land: LandDetail | null
  initialFarmer: PickedFarmer | null
  initialLocation: LocationSummary | null
}) {
  const navigate = useNavigate()
  const toast = useToast()
  const units = useAreaUnits()
  const save = useSaveLand(land?.id)
  const [farmer, setFarmer] = useState<PickedFarmer | null>(initialFarmer)
  const [farmerError, setFarmerError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  // When a farmer is picked from search we only know their village name, so start the place
  // lists from the farmer's full record once it loads (handled by the key on VillagePicker).
  const pickedDetail = useFarmer(!land && farmer && farmer.id !== initialFarmer?.id ? farmer.id : 0)
  const startLocation = land?.location ?? pickedDetail.data?.location ?? initialLocation

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LandValues, unknown, z.output<typeof landSchema>>({
    resolver: zodResolver(landSchema),
    defaultValues: land
      ? {
          village: String(land.location.village),
          survey_number: land.survey_number,
          khata_number: land.khata_number,
          area: String(Number(land.area)),
          area_unit: String(land.area_unit.id),
          irrigation_type: land.irrigation_type,
          remarks: land.remarks,
        }
      : {
          village: initialLocation ? String(initialLocation.village) : '',
          survey_number: '',
          khata_number: '',
          area: '',
          area_unit: '',
          irrigation_type: '',
          remarks: '',
        },
  })

  // A newly picked farmer's home village is the usual place of their land.
  const pickedVillage = pickedDetail.data?.location.village
  useEffect(() => {
    if (pickedVillage && !getValues('village')) setValue('village', String(pickedVillage))
  }, [pickedVillage, getValues, setValue])

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    if (!land && !farmer) {
      setFarmerError('Choose the farmer who holds this land.')
      return
    }
    try {
      const saved = await save.mutateAsync({
        ...(land ? {} : { farmer: farmer!.id }),
        village: Number(values.village),
        survey_number: values.survey_number,
        khata_number: values.khata_number,
        area: values.area,
        area_unit: Number(values.area_unit),
        irrigation_type: values.irrigation_type as IrrigationType | '',
        remarks: values.remarks,
      })
      toast.success(land ? 'Land record saved' : 'Land record added', `Survey ${saved.survey_number}, ${saved.location.village_name}`)
      if (!land && saved.same_plot_elsewhere.length) {
        toast.info('Same plot held by others', `${saved.same_plot_elsewhere.length} other farmer(s) have this survey number in ${saved.location.village_name}.`)
      }
      navigate(`/land/${saved.id}`, { replace: true })
    } catch (error) {
      const message = applyServerErrors(error, setError, FIELDS)
      const apiError = ApiError.from(error)
      if (apiError.fields.farmer) setFarmerError(apiError.fields.farmer[0]!)
      setFormError(message)
    }
  })

  const field = (name: (typeof FIELDS)[number], hint = false) => ({
    invalid: !!errors[name],
    'aria-describedby': describedBy(name, !!errors[name], hint),
  })

  return (
    <>
      <PageHeader
        title={land ? 'Edit land record' : 'Add land'}
        description={
          land ? `${land.farmer.full_name} · Survey ${land.survey_number}` : 'Record a plot held by a farmer. Crops are registered on it afterwards.'
        }
        breadcrumbs={[
          { label: 'Land', to: '/land' },
          { label: 'Land records', to: '/land/list' },
          ...(land ? [{ label: `Survey ${land.survey_number}`, to: `/land/${land.id}` }] : []),
          { label: land ? 'Edit' : 'Add land' },
        ]}
      />
      <form onSubmit={onSubmit} noValidate aria-label={land ? 'Edit land record' : 'Add land'} className="max-w-3xl space-y-6">
        {formError && <Alert tone="danger">{formError}</Alert>}
        {!land && (
          <Card>
            <CardBody className="space-y-2">
              <h2 className="text-[15px] font-semibold text-slate-900">Farmer</h2>
              <FarmerPicker
                id="farmer"
                value={farmer}
                invalid={!!farmerError}
                onChange={(f) => {
                  setFarmer(f)
                  setFarmerError(null)
                }}
                disabledReason={(f) => (f.status === 'REJECTED' ? 'Registration rejected' : null)}
              />
              {farmerError && (
                <p className="text-sm text-red-600" role="alert">
                  {farmerError}
                </p>
              )}
            </CardBody>
          </Card>
        )}
        <Card>
          <CardBody className="space-y-5">
            <h2 className="text-[15px] font-semibold text-slate-900">Plot</h2>
            {land && land.crops.some((c) => c.status !== 'CANCELLED') && (
              <Alert tone="info">Crops are registered on this land, so its village, survey number and unit cannot be changed.</Alert>
            )}
            <Controller
              control={control}
              name="village"
              render={({ field: f }) => (
                <VillagePicker
                  key={startLocation ? `${startLocation.taluka}` : 'none'}
                  idPrefix="land"
                  value={f.value}
                  onChange={f.onChange}
                  initial={startLocation}
                  error={errors.village?.message}
                  required
                />
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="survey_number" label="Survey / khesra number" error={errors.survey_number?.message} required>
                <Input id="survey_number" placeholder="e.g. 245/3" autoComplete="off" {...field('survey_number')} {...register('survey_number')} />
              </FormField>
              <FormField id="khata_number" label="Khata number" error={errors.khata_number?.message}>
                <Input id="khata_number" autoComplete="off" {...field('khata_number')} {...register('khata_number')} />
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
              <FormField id="area" label="Area" error={errors.area?.message} required>
                <Input id="area" inputMode="decimal" placeholder="e.g. 1.5" {...field('area')} {...register('area')} />
              </FormField>
              <FormField
                id="area_unit"
                label="Unit"
                error={errors.area_unit?.message}
                hint={units.data && units.data.length <= 2 ? 'Local units such as bigha are added under Varieties and units.' : undefined}
                required
              >
                <Select id="area_unit" {...field('area_unit', true)} {...register('area_unit')}>
                  <option value="">Choose…</option>
                  {units.data?.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <FormField id="irrigation_type" label="Irrigation" error={errors.irrigation_type?.message}>
              <Select id="irrigation_type" {...field('irrigation_type')} {...register('irrigation_type')}>
                <option value="">Not recorded</option>
                {(Object.keys(IRRIGATION_LABELS) as IrrigationType[]).map((k) => (
                  <option key={k} value={k}>
                    {IRRIGATION_LABELS[k]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="remarks" label="Remarks" error={errors.remarks?.message}>
              <Textarea id="remarks" rows={2} {...field('remarks')} {...register('remarks')} />
            </FormField>
          </CardBody>
        </Card>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {land ? 'Save changes' : 'Add land'}
          </Button>
        </div>
      </form>
    </>
  )
}
