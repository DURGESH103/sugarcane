import { useState } from 'react'
import { MapPin, Pencil, Plus } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  FormField,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { useDistricts, useSaveTaluka, useSaveVillage, useStates, useTalukas, useVillages } from '../api'
import type { Taluka, Village } from '../types'

type Editing = { kind: 'taluka'; item: Taluka | null } | { kind: 'village'; item: Village | null } | null

/** Talukas and villages used by registration. States and districts are fixed lists. */
export function LocationsPage() {
  const states = useStates()
  const [stateId, setStateId] = useState<number | null>(null)
  const home = states.data?.find((s) => s.code === 'MH')
  const activeState = stateId ?? home?.id ?? null
  const districts = useDistricts(activeState)
  const [districtId, setDistrictId] = useState<number | null>(null)
  const talukas = useTalukas(districtId, true)
  const [talukaId, setTalukaId] = useState<number | null>(null)
  const villages = useVillages(talukaId, true)
  const [editing, setEditing] = useState<Editing>(null)
  const taluka = talukas.data?.find((t) => t.id === talukaId) ?? null

  return (
    <>
      <PageHeader
        title="Villages and talukas"
        description="Farmers choose their village from these lists when they register. Deactivate a place instead of deleting it."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Villages and talukas' }]}
      />
      <Card className="mb-6 grid gap-4 p-4 sm:grid-cols-2">
        <FormField id="loc-state" label="State">
          <Select
            id="loc-state"
            value={activeState ?? ''}
            onChange={(e) => {
              setStateId(Number(e.target.value) || null)
              setDistrictId(null)
              setTalukaId(null)
            }}
          >
            {states.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="loc-district" label="District">
          <Select
            id="loc-district"
            value={districtId ?? ''}
            onChange={(e) => {
              setDistrictId(Number(e.target.value) || null)
              setTalukaId(null)
            }}
          >
            <option value="">Choose district…</option>
            {districts.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          {activeState && districts.data?.length === 0 && <p className="text-xs text-slate-500">No districts are listed for this state.</p>}
        </FormField>
      </Card>

      {!districtId ? (
        <Card>
          <EmptyState icon={<MapPin className="size-6" />} title="Choose a district" description="Its talukas and villages will be shown here." />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-2">
            <CardHeader
              title="Talukas"
              actions={
                <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setEditing({ kind: 'taluka', item: null })}>
                  Add taluka
                </Button>
              }
            />
            <PlaceList
              loading={talukas.isLoading}
              error={talukas.isError ? ApiError.from(talukas.error).message : null}
              items={talukas.data ?? []}
              selected={talukaId}
              onSelect={(t) => setTalukaId(t.id)}
              onEdit={(t) => setEditing({ kind: 'taluka', item: t })}
              empty="No talukas yet. Add the first one."
            />
          </Card>
          <Card className="lg:col-span-3">
            <CardHeader
              title={taluka ? `Villages in ${taluka.name}` : 'Villages'}
              actions={
                taluka && (
                  <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setEditing({ kind: 'village', item: null })}>
                    Add village
                  </Button>
                )
              }
            />
            {!taluka ? (
              <p className="px-5 py-6 text-sm text-slate-500">Choose a taluka to see its villages.</p>
            ) : (
              <PlaceList
                loading={villages.isLoading}
                error={villages.isError ? ApiError.from(villages.error).message : null}
                items={villages.data ?? []}
                detail={(v) => (v.pincode ? `PIN ${v.pincode}` : 'No PIN code')}
                onEdit={(v) => setEditing({ kind: 'village', item: v })}
                empty="No villages yet. Add the first one."
              />
            )}
          </Card>
        </div>
      )}
      <PlaceDialog editing={editing} districtId={districtId} talukaId={talukaId} onClose={() => setEditing(null)} />
    </>
  )
}

function PlaceList<T extends { id: number; name: string; is_active: boolean }>({
  loading,
  error,
  items,
  selected,
  onSelect,
  onEdit,
  detail,
  empty,
}: {
  loading: boolean
  error: string | null
  items: T[]
  selected?: number | null
  onSelect?: (item: T) => void
  onEdit: (item: T) => void
  detail?: (item: T) => string
  empty: string
}) {
  if (loading)
    return (
      <div className="space-y-2 p-5">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    )
  if (error)
    return (
      <Alert tone="danger" className="m-5">
        {error}
      </Alert>
    )
  if (!items.length) return <p className="px-5 py-6 text-sm text-slate-500">{empty}</p>
  return (
    <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
      {items.map((item) => (
        <li key={item.id} className={cn('flex items-center gap-2 pr-3', selected === item.id && 'bg-brand-50')}>
          {onSelect ? (
            <button type="button" className="min-w-0 flex-1 px-5 py-3 text-left text-sm" aria-pressed={selected === item.id} onClick={() => onSelect(item)}>
              <span className={cn('font-medium', item.is_active ? 'text-slate-900' : 'text-slate-400')}>{item.name}</span>
            </button>
          ) : (
            <div className="min-w-0 flex-1 px-5 py-3 text-sm">
              <p className={cn('font-medium', item.is_active ? 'text-slate-900' : 'text-slate-400')}>{item.name}</p>
              {detail && <p className="text-xs text-slate-500">{detail(item)}</p>}
            </div>
          )}
          {!item.is_active && <Badge tone="neutral">Inactive</Badge>}
          <IconButton label={`Edit ${item.name}`} onClick={() => onEdit(item)}>
            <Pencil className="size-4" />
          </IconButton>
        </li>
      ))}
    </ul>
  )
}

function PlaceDialog({
  editing,
  districtId,
  talukaId,
  onClose,
}: {
  editing: Editing
  districtId: number | null
  talukaId: number | null
  onClose: () => void
}) {
  return (
    <Modal open={!!editing} onClose={onClose} size="sm" title={editing ? `${editing.item ? 'Edit' : 'Add'} ${editing.kind}` : ''}>
      {editing && (
        <PlaceForm key={`${editing.kind}-${editing.item?.id ?? 'new'}`} editing={editing} districtId={districtId} talukaId={talukaId} onClose={onClose} />
      )}
    </Modal>
  )
}

function PlaceForm({
  editing,
  districtId,
  talukaId,
  onClose,
}: {
  editing: NonNullable<Editing>
  districtId: number | null
  talukaId: number | null
  onClose: () => void
}) {
  const toast = useToast()
  const saveTaluka = useSaveTaluka()
  const saveVillage = useSaveVillage()
  const item = editing.item
  const [name, setName] = useState(item?.name ?? '')
  const [pincode, setPincode] = useState(editing.kind === 'village' ? (editing.item?.pincode ?? '') : '')
  const [active, setActive] = useState(item?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const pending = saveTaluka.isPending || saveVillage.isPending

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) {
      setError('Enter the name.')
      return
    }
    if (pincode && !/^[1-9]\d{5}$/.test(pincode)) {
      setError('Enter a valid 6-digit PIN code, or leave it empty.')
      return
    }
    setError(null)
    try {
      if (editing.kind === 'taluka') {
        await saveTaluka.mutateAsync({ id: item?.id, district: item ? undefined : districtId!, name: name.trim(), is_active: active })
      } else {
        await saveVillage.mutateAsync({ id: item?.id, taluka: item ? undefined : talukaId!, name: name.trim(), pincode, is_active: active })
      }
      toast.success(item ? 'Saved' : `${editing.kind === 'taluka' ? 'Taluka' : 'Village'} added`, name.trim())
      onClose()
    } catch (err) {
      const apiError = ApiError.from(err)
      setError(Object.values(apiError.fields)[0]?.[0] ?? apiError.message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <FormField id="place-name" label="Name" required>
        <Input id="place-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} data-autofocus />
      </FormField>
      {editing.kind === 'village' && (
        <FormField id="place-pin" label="PIN code" hint="Filled in for farmers who choose this village.">
          <Input id="place-pin" inputMode="numeric" maxLength={6} value={pincode} onChange={(e) => setPincode(e.target.value.trim())} />
        </FormField>
      )}
      {item && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 accent-brand-700" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active (shown to farmers when they register)
        </label>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  )
}
