import { useState } from 'react'
import { Alert, Button, Checkbox, DialogFooter, FormField, Input, Select, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { useSaveDevice } from '../api'
import { CONNECTION_TYPE_LABELS } from '../constants'
import { previewFrame } from '../frames'
import type { ConnectionType, Device, DeviceInput } from '../types'

const BAUD = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200]

function initial(device: Device | null): DeviceInput {
  if (device) {
    return {
      code: device.code,
      name: device.name,
      location: device.location,
      connection_type: device.connection_type,
      connection_settings: { ...device.connection_settings },
      parser_settings: { ...device.parser_settings },
      capacity_kg: String(Number(device.capacity_kg)),
      min_weight_kg: String(Number(device.min_weight_kg)),
      resolution_kg: String(Number(device.resolution_kg)),
      stability_count: device.stability_count,
      stability_tolerance_kg: String(Number(device.stability_tolerance_kg)),
      max_reading_age_seconds: device.max_reading_age_seconds,
      is_active: device.is_active,
    }
  }
  return {
    code: '',
    name: '',
    location: '',
    connection_type: 'SERIAL',
    connection_settings: { port: '', baudrate: 9600, bytesize: 8, parity: 'N', stopbits: 1 },
    parser_settings: { pattern: '', unit: 'KG', divisor: 1, stable_value: '', terminator: '\\r\\n' },
    capacity_kg: '',
    min_weight_kg: '0',
    resolution_kg: '10',
    stability_count: 3,
    stability_tolerance_kg: '10',
    max_reading_age_seconds: 10,
    // A real device stays inactive until its frame format is entered and tested.
    is_active: false,
  }
}

export function DeviceForm({ device, onDone }: { device: Device | null; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveDevice(device?.id)
  const [v, setV] = useState<DeviceInput>(() => initial(device))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [sample, setSample] = useState('')
  const set = <K extends keyof DeviceInput>(key: K, value: DeviceInput[K]) => setV((prev) => ({ ...prev, [key]: value }))
  const conn = (key: string, value: string | number) => setV((prev) => ({ ...prev, connection_settings: { ...prev.connection_settings, [key]: value } }))
  const parse = (key: string, value: string | number) => setV((prev) => ({ ...prev, parser_settings: { ...prev.parser_settings, [key]: value } }))
  const simulator = v.connection_type === 'SIMULATOR'
  const preview = sample ? previewFrame(v.parser_settings, sample) : null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const problems: Record<string, string> = {}
    if (!/^[A-Za-z0-9-]{2,20}$/.test(v.code)) problems.code = 'Use 2 to 20 letters, digits or dashes, e.g. WB-1.'
    if (!v.name.trim()) problems.name = 'Enter a name.'
    if (!(Number(v.capacity_kg) > 0)) problems.capacity_kg = 'Enter the capacity in kilograms.'
    setErrors(problems)
    if (Object.keys(problems).length) return
    setFormError(null)
    try {
      const saved = await save.mutateAsync(v)
      toast.success(device ? 'Weighbridge saved' : 'Weighbridge added', saved.code)
      onDone()
    } catch (error) {
      const apiError = ApiError.from(error)
      setErrors(Object.fromEntries(Object.entries(apiError.fields).map(([k, m]) => [k, m[0]!])))
      setFormError(apiError.message)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label="Weighbridge">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="d-code" label="Code" error={errors.code} hint="Printed on slips." required>
          <Input id="d-code" className="font-mono uppercase" value={v.code} onChange={(e) => set('code', e.target.value)} />
        </FormField>
        <FormField id="d-name" label="Name" error={errors.name} required>
          <Input id="d-name" value={v.name} onChange={(e) => set('name', e.target.value)} />
        </FormField>
      </div>
      <FormField id="d-location" label="Location">
        <Input id="d-location" value={v.location} onChange={(e) => set('location', e.target.value)} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="d-capacity" label="Capacity (kg)" error={errors.capacity_kg} required>
          <Input id="d-capacity" inputMode="decimal" value={v.capacity_kg} onChange={(e) => set('capacity_kg', e.target.value)} />
        </FormField>
        <FormField id="d-min" label="Minimum (kg)" error={errors.min_weight_kg}>
          <Input id="d-min" inputMode="decimal" value={v.min_weight_kg} onChange={(e) => set('min_weight_kg', e.target.value)} />
        </FormField>
        <FormField id="d-res" label="Division (kg)" error={errors.resolution_kg}>
          <Input id="d-res" inputMode="decimal" value={v.resolution_kg} onChange={(e) => set('resolution_kg', e.target.value)} />
        </FormField>
      </div>

      <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-800">Connection</legend>
        <FormField id="d-type" label="Connected by" error={errors.connection_type}>
          <Select
            id="d-type"
            value={v.connection_type}
            onChange={(e) => {
              const type = e.target.value as ConnectionType
              const defaults: Record<ConnectionType, Record<string, string | number>> = {
                SERIAL: { port: '', baudrate: 9600, bytesize: 8, parity: 'N', stopbits: 1 },
                USB_SERIAL: { port: '', baudrate: 9600, bytesize: 8, parity: 'N', stopbits: 1 },
                TCP: { host: '', port: '' },
                MANUFACTURER_API: { url: '', poll_seconds: 1 },
                SIMULATOR: {},
              }
              setV((prev) => ({ ...prev, connection_type: type, connection_settings: defaults[type], is_active: type === 'SIMULATOR' ? true : prev.is_active }))
            }}
          >
            {(Object.keys(CONNECTION_TYPE_LABELS) as ConnectionType[]).map((t) => (
              <option key={t} value={t}>
                {CONNECTION_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </FormField>
        {(v.connection_type === 'SERIAL' || v.connection_type === 'USB_SERIAL') && (
          <div className="grid gap-4 sm:grid-cols-5">
            <FormField id="d-port" label="Port" className="sm:col-span-2" hint="COM3 or /dev/ttyUSB0">
              <Input id="d-port" value={String(v.connection_settings.port ?? '')} onChange={(e) => conn('port', e.target.value)} />
            </FormField>
            <FormField id="d-baud" label="Baud">
              <Select id="d-baud" value={String(v.connection_settings.baudrate ?? 9600)} onChange={(e) => conn('baudrate', Number(e.target.value))}>
                {BAUD.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="d-bits" label="Data, parity, stop">
              <div className="flex gap-1">
                <Select aria-label="Data bits" value={String(v.connection_settings.bytesize ?? 8)} onChange={(e) => conn('bytesize', Number(e.target.value))}>
                  {[8, 7, 6, 5].map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
                <Select aria-label="Parity" value={String(v.connection_settings.parity ?? 'N')} onChange={(e) => conn('parity', e.target.value)}>
                  {['N', 'E', 'O'].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </Select>
              </div>
            </FormField>
            <FormField id="d-stop" label="Stop bits">
              <Select id="d-stop" value={String(v.connection_settings.stopbits ?? 1)} onChange={(e) => conn('stopbits', Number(e.target.value))}>
                {[1, 1.5, 2].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Select>
            </FormField>
          </div>
        )}
        {v.connection_type === 'TCP' && (
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="d-host" label="Indicator IP or host" className="sm:col-span-2">
              <Input id="d-host" value={String(v.connection_settings.host ?? '')} onChange={(e) => conn('host', e.target.value)} />
            </FormField>
            <FormField id="d-tcp" label="TCP port">
              <Input
                id="d-tcp"
                inputMode="numeric"
                value={String(v.connection_settings.port ?? '')}
                onChange={(e) => conn('port', Number(e.target.value) || '')}
              />
            </FormField>
          </div>
        )}
        {v.connection_type === 'MANUFACTURER_API' && (
          <>
            <FormField id="d-url" label="Manufacturer API address">
              <Input id="d-url" value={String(v.connection_settings.url ?? '')} onChange={(e) => conn('url', e.target.value)} />
            </FormField>
            <Alert tone="info">
              This adapter is completed once the manufacturer's API documentation is available. Until then the agent will not read this device.
            </Alert>
          </>
        )}
        {simulator && <Alert tone="warning">The simulator invents weights for testing and training. Never use it for real weighments.</Alert>}
        {errors.connection_settings && <p className="text-sm text-red-600">{errors.connection_settings}</p>}
      </fieldset>

      {!simulator && (
        <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-semibold text-slate-800">Frame format (from the indicator's manual)</legend>
          <FormField
            id="d-pattern"
            label="Frame pattern"
            hint="A regular expression with a group named weight, and optionally one named stable. Example: (?P<stable>ST|US),GS,(?P<weight>[+-]?\d+)kg"
          >
            <Input id="d-pattern" className="font-mono" value={String(v.parser_settings.pattern ?? '')} onChange={(e) => parse('pattern', e.target.value)} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-4">
            <FormField id="d-unit" label="Unit sent">
              <Select id="d-unit" value={String(v.parser_settings.unit ?? 'KG')} onChange={(e) => parse('unit', e.target.value)}>
                <option value="KG">kg</option>
                <option value="QUINTAL">quintal</option>
                <option value="TONNE">tonne</option>
              </Select>
            </FormField>
            <FormField id="d-div" label="Divide by" hint="For implied decimals">
              <Select id="d-div" value={String(v.parser_settings.divisor ?? 1)} onChange={(e) => parse('divisor', Number(e.target.value))}>
                {[1, 10, 100, 1000].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="d-stable" label="Stable text" hint="e.g. ST">
              <Input id="d-stable" value={String(v.parser_settings.stable_value ?? '')} onChange={(e) => parse('stable_value', e.target.value)} />
            </FormField>
            <FormField id="d-term" label="Frame ends with">
              <Input
                id="d-term"
                className="font-mono"
                value={String(v.parser_settings.terminator ?? '\\r\\n')}
                onChange={(e) => parse('terminator', e.target.value)}
              />
            </FormField>
          </div>
          <FormField id="d-sample" label="Test with a frame copied from the indicator">
            <Input id="d-sample" className="font-mono" value={sample} onChange={(e) => setSample(e.target.value)} placeholder="ST,GS,+0024560kg" />
          </FormField>
          {preview && (
            <p className={preview.ok ? 'text-sm text-emerald-700' : 'text-sm text-red-700'} role="status">
              {preview.message}
            </p>
          )}
          {errors.parser_settings && <p className="text-sm text-red-600">{errors.parser_settings}</p>}
        </fieldset>
      )}

      <fieldset className="grid gap-4 rounded-lg border border-slate-200 p-4 sm:grid-cols-3">
        <legend className="px-1 text-sm font-semibold text-slate-800">Reading checks</legend>
        <FormField id="d-count" label="Steady readings for stable">
          <Input id="d-count" inputMode="numeric" value={String(v.stability_count)} onChange={(e) => set('stability_count', Number(e.target.value) || 1)} />
        </FormField>
        <FormField id="d-tol" label="Allowed wobble (kg)">
          <Input id="d-tol" inputMode="decimal" value={v.stability_tolerance_kg} onChange={(e) => set('stability_tolerance_kg', e.target.value)} />
        </FormField>
        <FormField id="d-age" label="Reading valid for (s)" error={errors.max_reading_age_seconds}>
          <Input
            id="d-age"
            inputMode="numeric"
            value={String(v.max_reading_age_seconds)}
            onChange={(e) => set('max_reading_age_seconds', Number(e.target.value) || 10)}
          />
        </FormField>
      </fieldset>

      <Checkbox
        label="In use"
        description={simulator ? 'Simulators can be used straight away.' : 'Activate once the frame pattern is entered and tested.'}
        checked={v.is_active}
        onChange={(e) => set('is_active', e.target.checked)}
      />
      <DialogFooter inset="drawer">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          {device ? 'Save weighbridge' : 'Add weighbridge'}
        </Button>
      </DialogFooter>
    </form>
  )
}
