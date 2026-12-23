import { X } from 'lucide-react'
import { Button, Input, Select } from '@/components/ui'
import { FarmerPicker } from '@/features/farmers/components/FarmerPicker'
import { useFarmer } from '@/features/farmers/api'
import { toPicked } from '@/features/farmers/picked'
import { useVarieties } from '@/features/land/api'
import { useDistricts, useStates, useTalukas, useVillages } from '@/features/locations/api'
import { useSeasons } from '@/features/seasons/api'
import type { ReportInfo } from '../types'

export type FilterValues = Record<string, string>

interface Props {
  report: ReportInfo
  values: FilterValues
  onChange: (changes: FilterValues) => void
  onClear: () => void
  active: number
}

const label = 'text-xs font-medium text-slate-600'

/** The filters a report accepts, laid out in one responsive grid above the results. */
export function ReportFilters({ report, values, onChange, onClear, active }: Props) {
  const keys = new Set(report.filters.map((f) => f.key))
  const required = new Set(report.filters.filter((f) => f.required).map((f) => f.key))
  const seasons = useSeasons(keys.has('season'))
  const varieties = useVarieties(true)
  const choices = report.filters.filter((f) => f.choices)

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
      {keys.has('farmer') && (
        <div className={`${label} sm:col-span-2`}>
          <span className="mb-1 block">Farmer{required.has('farmer') && <span className="text-red-600"> *</span>}</span>
          <FarmerFilter value={values.farmer} onChange={(farmer) => onChange({ farmer })} />
        </div>
      )}
      {keys.has('date_from') && (
        <label className={label}>
          From
          <Input type="date" value={values.date_from} max={values.date_to || undefined} onChange={(e) => onChange({ date_from: e.target.value })} />
        </label>
      )}
      {keys.has('date_to') && (
        <label className={label}>
          {keys.has('date_from') ? 'To' : 'As of'}
          <Input type="date" value={values.date_to} min={values.date_from || undefined} onChange={(e) => onChange({ date_to: e.target.value })} />
        </label>
      )}
      {keys.has('season') && (
        <label className={label}>
          Season
          <Select value={values.season} onChange={(e) => onChange({ season: e.target.value })}>
            <option value="">All seasons</option>
            {seasons.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {keys.has('variety') && (
        <label className={label}>
          Variety
          <Select value={values.variety} onChange={(e) => onChange({ variety: e.target.value })}>
            <option value="">All varieties</option>
            {varieties.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.code}
              </option>
            ))}
          </Select>
        </label>
      )}
      {choices.map((f) => (
        <label key={f.key} className={label}>
          {f.label}
          <Select value={values[f.key]} onChange={(e) => onChange({ [f.key]: e.target.value })}>
            <option value="">All</option>
            {f.choices!.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </label>
      ))}
      {(keys.has('district') || keys.has('village')) && <PlaceFilter values={values} onChange={onChange} />}
      {active > 0 && (
        <div className="sm:col-span-2 lg:col-span-4">
          <Button variant="ghost" size="sm" icon={<X className="size-4" />} onClick={onClear}>
            Clear filters
          </Button>
        </div>
      )}
    </div>
  )
}

function FarmerFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const id = Number(value || 0)
  const farmer = useFarmer(id)
  const picked = farmer.data ? toPicked({ ...farmer.data, village_name: farmer.data.location.village_name }) : null
  if (id > 0 && farmer.isLoading) return <p className="py-2 text-sm text-slate-500">Loading farmer…</p>
  return <FarmerPicker id="report-farmer" value={picked} onChange={(f) => onChange(f ? String(f.id) : '')} />
}

/**
 * State → district → taluka → village. Only district and village reach the report; state and
 * taluka narrow the lists (and stay in the address bar so a shared link opens the same lists).
 */
function PlaceFilter({ values, onChange }: { values: FilterValues; onChange: (changes: FilterValues) => void }) {
  const states = useStates()
  const districts = useDistricts(values.state ? Number(values.state) : null)
  const talukas = useTalukas(values.district ? Number(values.district) : null)
  const villages = useVillages(values.taluka ? Number(values.taluka) : null)
  return (
    <>
      <label className={label}>
        State
        <Select value={values.state} onChange={(e) => onChange({ state: e.target.value, district: '', taluka: '', village: '' })}>
          <option value="">All states</option>
          {states.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </label>
      <label className={label}>
        District
        <Select value={values.district} disabled={!values.state} onChange={(e) => onChange({ district: e.target.value, taluka: '', village: '' })}>
          <option value="">{values.state ? 'All districts' : 'Choose a state first'}</option>
          {districts.data?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </label>
      <label className={label}>
        Taluka
        <Select value={values.taluka} disabled={!values.district} onChange={(e) => onChange({ taluka: e.target.value, village: '' })}>
          <option value="">{values.district ? 'All talukas' : 'Choose a district first'}</option>
          {talukas.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </label>
      <label className={label}>
        Village
        <Select value={values.village} disabled={!values.taluka} onChange={(e) => onChange({ village: e.target.value })}>
          <option value="">{values.taluka ? 'All villages' : 'Choose a taluka first'}</option>
          {villages.data?.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </Select>
      </label>
    </>
  )
}
