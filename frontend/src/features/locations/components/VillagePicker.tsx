import { useState } from 'react'
import { FormField, Select, describedBy } from '@/components/ui'
import { useDistricts, useStates, useTalukas, useVillages } from '../api'
import type { LocationSummary } from '../types'

interface VillagePickerProps {
  idPrefix: string
  /** Selected village id ('' when none). */
  value: string
  onChange: (villageId: string) => void
  /** Where to start: the current village's place, or the farmer's home village. */
  initial?: Pick<LocationSummary, 'state' | 'district' | 'taluka'> | null
  error?: string
  required?: boolean
}

/** State → district → taluka → village chooser for a single village field. */
export function VillagePicker({ idPrefix, value, onChange, initial, error, required }: VillagePickerProps) {
  const [state, setState] = useState(initial ? String(initial.state) : '')
  const [district, setDistrict] = useState(initial ? String(initial.district) : '')
  const [taluka, setTaluka] = useState(initial ? String(initial.taluka) : '')
  const states = useStates()
  const districts = useDistricts(state ? Number(state) : null)
  const talukas = useTalukas(district ? Number(district) : null)
  const villages = useVillages(taluka ? Number(taluka) : null)
  const id = (name: string) => `${idPrefix}-${name}`
  const failed = [states, districts, talukas, villages].some((q) => q.isError)

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {failed && <p className="text-sm text-red-600 sm:col-span-2">The place lists could not be loaded. Check your connection and try again.</p>}
      <FormField id={id('state')} label="State">
        <Select
          id={id('state')}
          value={state}
          onChange={(e) => {
            setState(e.target.value)
            setDistrict('')
            setTaluka('')
            onChange('')
          }}
        >
          <option value="">Choose…</option>
          {states.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={id('district')} label="District">
        <Select
          id={id('district')}
          value={district}
          disabled={!state}
          onChange={(e) => {
            setDistrict(e.target.value)
            setTaluka('')
            onChange('')
          }}
        >
          <option value="">Choose…</option>
          {districts.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={id('taluka')} label="Taluka / block">
        <Select
          id={id('taluka')}
          value={taluka}
          disabled={!district}
          onChange={(e) => {
            setTaluka(e.target.value)
            onChange('')
          }}
        >
          <option value="">Choose…</option>
          {talukas.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={id('village')} label="Village" error={error} required={required}>
        <Select
          id={id('village')}
          value={value}
          disabled={!taluka}
          invalid={!!error}
          aria-describedby={describedBy(id('village'), !!error)}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choose…</option>
          {villages.data?.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </Select>
      </FormField>
    </div>
  )
}
