import { useEffect, useRef } from 'react'
import { useWatch, type FieldErrors, type FieldValues, type Path, type PathValue, type UseFormReturn } from 'react-hook-form'
import { FormField, Input, Select, Textarea, describedBy } from '@/components/ui'
import { useDistricts, useStates, useTalukas, useVillages } from '@/features/locations/api'
import type { AddressValues } from '../schemas'

type AddressForm = FieldValues & AddressValues

const DEFAULT_STATE_CODE = 'MH'

/**
 * State → district → taluka → village pickers plus address line and PIN code.
 * Choosing a parent clears its children; choosing a village fills an empty PIN code.
 */
export function AddressFields<T extends AddressForm>({
  form,
  idPrefix = 'addr',
  size = 'md',
}: {
  form: UseFormReturn<T>
  idPrefix?: string
  size?: 'md' | 'lg'
}) {
  const { register, setValue, getValues, control } = form
  const errors = form.formState.errors as FieldErrors<AddressValues>
  const p = (name: keyof AddressValues) => name as unknown as Path<T>
  const set = (name: keyof AddressValues, value: string) =>
    setValue(p(name), value as PathValue<T, Path<T>>, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })

  const [state, district, taluka, village] = useWatch({ control, name: [p('state'), p('district'), p('taluka'), p('village')] }) as string[]
  const states = useStates()
  const districts = useDistricts(state ? Number(state) : null)
  const talukas = useTalukas(district ? Number(district) : null)
  const villages = useVillages(taluka ? Number(taluka) : null)

  // Default to the factory's state once the list arrives.
  const defaulted = useRef(false)
  useEffect(() => {
    if (defaulted.current || !states.data) return
    defaulted.current = true
    if (!getValues(p('state'))) {
      const home = states.data.find((s) => s.code === DEFAULT_STATE_CODE)
      if (home) setValue(p('state'), String(home.id) as PathValue<T, Path<T>>)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states.data])

  const id = (name: string) => `${idPrefix}-${name}`
  const fieldClass = size === 'lg' ? 'h-12 text-base' : undefined
  const listError = [states, districts, talukas, villages].find((q) => q.isError)

  return (
    <div className="space-y-5">
      {listError && <p className="text-sm text-red-600">The address lists could not be loaded. Check your connection and try again.</p>}
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id={id('state')} label="State" error={errors.state?.message} required>
          <Select
            id={id('state')}
            className={fieldClass}
            invalid={!!errors.state}
            aria-describedby={describedBy(id('state'), !!errors.state)}
            {...register(p('state'), {
              onChange: () => {
                set('district', '')
                set('taluka', '')
                set('village', '')
              },
            })}
          >
            <option value="">{states.isLoading ? 'Loading…' : 'Choose state…'}</option>
            {states.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id={id('district')} label="District" error={errors.district?.message} required>
          <Select
            id={id('district')}
            className={fieldClass}
            disabled={!state}
            invalid={!!errors.district}
            aria-describedby={describedBy(id('district'), !!errors.district)}
            {...register(p('district'), {
              onChange: () => {
                set('taluka', '')
                set('village', '')
              },
            })}
          >
            <option value="">{districts.isLoading ? 'Loading…' : 'Choose district…'}</option>
            {districts.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          id={id('taluka')}
          label="Taluka"
          error={errors.taluka?.message}
          hint={district && talukas.data?.length === 0 ? 'No talukas are set up for this district yet. Contact the factory office.' : undefined}
          required
        >
          <Select
            id={id('taluka')}
            className={fieldClass}
            disabled={!district}
            invalid={!!errors.taluka}
            aria-describedby={describedBy(id('taluka'), !!errors.taluka, !!district && talukas.data?.length === 0)}
            {...register(p('taluka'), { onChange: () => set('village', '') })}
          >
            <option value="">{talukas.isLoading ? 'Loading…' : 'Choose taluka…'}</option>
            {talukas.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          id={id('village')}
          label="Village"
          error={errors.village?.message}
          hint={taluka && villages.data?.length === 0 ? 'No villages are set up for this taluka yet. Contact the factory office.' : undefined}
          required
        >
          <Select
            id={id('village')}
            className={fieldClass}
            disabled={!taluka}
            invalid={!!errors.village}
            aria-describedby={describedBy(id('village'), !!errors.village, !!taluka && villages.data?.length === 0)}
            {...register(p('village'), {
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                const chosen = villages.data?.find((v) => String(v.id) === e.target.value)
                if (chosen?.pincode && !getValues(p('pincode'))) set('pincode', chosen.pincode)
              },
            })}
          >
            <option value="">{villages.isLoading ? 'Loading…' : 'Choose village…'}</option>
            {villages.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            {/* Keep a village that has since been deactivated visible while editing. */}
            {village && villages.data && !villages.data.some((v) => String(v.id) === village) && <option value={village}>Current village</option>}
          </Select>
        </FormField>
      </div>
      <FormField id={id('address_line')} label="House, street or locality" error={errors.address_line?.message} required>
        <Textarea
          id={id('address_line')}
          rows={2}
          autoComplete="street-address"
          className={size === 'lg' ? 'text-base' : undefined}
          invalid={!!errors.address_line}
          aria-describedby={describedBy(id('address_line'), !!errors.address_line)}
          {...register(p('address_line'))}
        />
      </FormField>
      <FormField id={id('pincode')} label="PIN code" error={errors.pincode?.message} required className="sm:max-w-[12rem]">
        <Input
          id={id('pincode')}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          inputSize={size}
          invalid={!!errors.pincode}
          aria-describedby={describedBy(id('pincode'), !!errors.pincode)}
          {...register(p('pincode'))}
        />
      </FormField>
    </div>
  )
}
