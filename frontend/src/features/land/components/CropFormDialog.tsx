import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import type { z } from 'zod'
import { Alert, Button, Checkbox, FormField, Input, Modal, Select, Textarea, describedBy, useToast } from '@/components/ui'
import { useSeasons } from '@/features/seasons/api'
import { applyServerErrors } from '@/lib/forms'
import { useSaveCrop, useVarieties } from '../api'
import { formatArea } from '../constants'
import { cropSchema, freeArea, today, type CropValues } from '../schemas'
import type { AreaUnitRef, CropBrief } from '../types'

export interface CropLand {
  id: number
  survey_number: string
  area: string
  area_unit: AreaUnitRef
  crops: CropBrief[]
}

const FIELDS = ['season', 'variety', 'crop_type', 'planting_date', 'planted_area', 'expected_harvest_date', 'harvest_completed_on', 'remarks'] as const

export function CropFormDialog({ open, onClose, land, crop }: { open: boolean; onClose: () => void; land: CropLand; crop?: CropBrief | null }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={crop ? `Edit crop ${crop.registration_number}` : 'Register crop'}
      description={`Survey ${land.survey_number} · ${formatArea(land.area, land.area_unit.name)}`}
      size="lg"
    >
      {open && <CropForm land={land} crop={crop ?? null} onDone={onClose} />}
    </Modal>
  )
}

function CropForm({ land, crop, onDone }: { land: CropLand; crop: CropBrief | null; onDone: () => void }) {
  const toast = useToast()
  const seasons = useSeasons()
  const varieties = useVarieties()
  const save = useSaveCrop(crop?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const active = seasons.data?.find((s) => s.status === 'ACTIVE')

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<CropValues, unknown, z.output<typeof cropSchema>>({
    resolver: zodResolver(cropSchema),
    defaultValues: crop
      ? {
          season: String(crop.season.id),
          variety: String(crop.variety.id),
          crop_type: crop.crop_type,
          planting_date: crop.planting_date,
          planted_area: String(Number(crop.planted_area)),
          expected_harvest_date: crop.expected_harvest_date,
          already_harvested: false,
          harvest_completed_on: '',
          remarks: '',
        }
      : {
          season: '',
          variety: '',
          crop_type: 'PLANT',
          planting_date: '',
          planted_area: '',
          expected_harvest_date: '',
          already_harvested: false,
          harvest_completed_on: '',
          remarks: '',
        },
  })

  // New crops go to the active season unless the user picks another.
  const activeId = active?.id
  useEffect(() => {
    if (activeId && !getValues('season')) setValue('season', String(activeId))
  }, [activeId, getValues, setValue])

  const [seasonId, alreadyHarvested] = useWatch({ control, name: ['season', 'already_harvested'] })
  const season = seasons.data?.find((s) => String(s.id) === seasonId)
  const closedSeason = season?.status === 'CLOSED'
  const used = land.crops.filter((c) => String(c.season.id) === seasonId && c.status !== 'CANCELLED' && c.id !== crop?.id).map((c) => c.planted_area)
  const free = freeArea(land.area, used)
  // A variety retired after registration still shows on the crop being edited.
  const varietyOptions = [...(varieties.data ?? [])]
  if (crop && !varietyOptions.some((v) => v.id === crop.variety.id))
    varietyOptions.push({ ...crop.variety, description: '', is_active: false, created_at: '', updated_at: '' })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const harvested = values.already_harvested || closedSeason
      const saved = await save.mutateAsync({
        ...(crop ? {} : { land: land.id, season: Number(values.season) }),
        variety: Number(values.variety),
        crop_type: values.crop_type,
        planting_date: values.planting_date,
        planted_area: values.planted_area,
        expected_harvest_date: values.expected_harvest_date,
        ...(crop ? {} : { harvest_completed_on: harvested ? values.harvest_completed_on || null : null }),
        remarks: values.remarks,
      })
      toast.success(crop ? 'Crop saved' : 'Crop registered', `${saved.registration_number} · ${saved.variety.code}`)
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS))
    }
  })

  const field = (name: (typeof FIELDS)[number], hint = false) => ({ invalid: !!errors[name], 'aria-describedby': describedBy(name, !!errors[name], hint) })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={crop ? 'Edit crop' : 'Register crop'}>
      {formError && <Alert tone="danger">{formError}</Alert>}
      {varieties.data && varieties.data.length === 0 && (
        <Alert tone="warning" title="No cane varieties yet">
          A manager must add the varieties your factory accepts under Land → Varieties and units.
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="season" label="Season" error={errors.season?.message} required>
          <Select id="season" disabled={!!crop} {...field('season')} {...register('season')}>
            <option value="">Choose…</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.status_label.toLowerCase()})
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="variety" label="Cane variety" error={errors.variety?.message} required>
          <Select id="variety" {...field('variety')} {...register('variety')}>
            <option value="">Choose…</option>
            {varietyOptions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code === v.name ? v.code : `${v.code} — ${v.name}`}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="crop_type" label="Crop" error={errors.crop_type?.message} required>
          <Select id="crop_type" {...field('crop_type')} {...register('crop_type')}>
            <option value="PLANT">Plant crop (newly planted)</option>
            <option value="RATOON">Ratoon (regrowth after a harvest)</option>
          </Select>
        </FormField>
        <FormField
          id="planted_area"
          label={`Planted area (${land.area_unit.name.toLowerCase()})`}
          error={errors.planted_area?.message}
          hint={seasonId ? `${formatArea(free, land.area_unit.name)} free in this season` : undefined}
          required
        >
          <Input id="planted_area" inputMode="decimal" {...field('planted_area', !!seasonId)} {...register('planted_area')} />
        </FormField>
        <FormField id="planting_date" label="Planting date" error={errors.planting_date?.message} required>
          <Input id="planting_date" type="date" max={today()} {...field('planting_date')} {...register('planting_date')} />
        </FormField>
        <FormField id="expected_harvest_date" label="Expected harvest" error={errors.expected_harvest_date?.message} required>
          <Input id="expected_harvest_date" type="date" {...field('expected_harvest_date')} {...register('expected_harvest_date')} />
        </FormField>
      </div>
      {!crop && (
        <div className="space-y-3 rounded-lg bg-slate-50 p-3">
          {closedSeason ? (
            <p className="text-sm text-slate-600">This season is closed, so the crop is recorded as already harvested.</p>
          ) : (
            <Checkbox label="Already harvested (recording a past crop)" {...register('already_harvested')} />
          )}
          {(alreadyHarvested || closedSeason) && (
            <FormField id="harvest_completed_on" label="Harvest finished on" error={errors.harvest_completed_on?.message} required>
              <Input id="harvest_completed_on" type="date" max={today()} {...field('harvest_completed_on')} {...register('harvest_completed_on')} />
            </FormField>
          )}
        </div>
      )}
      <FormField id="remarks" label="Remarks" error={errors.remarks?.message}>
        <Textarea id="remarks" rows={2} {...field('remarks')} {...register('remarks')} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {crop ? 'Save crop' : 'Register crop'}
        </Button>
      </div>
    </form>
  )
}
