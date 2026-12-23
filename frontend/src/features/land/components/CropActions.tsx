import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Alert, Button, FormField, Input, Modal, ReasonDialog, Textarea, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { useCropAction, type CropAction } from '../api'
import { today } from '../schemas'
import type { CropBrief } from '../types'
import { CropFormDialog, type CropLand } from './CropFormDialog'

/** Buttons for what can be done to a crop now, with their dialogs. Hidden without land.manage. */
export function CropActions({ crop, land, compact }: { crop: CropBrief; land: CropLand; compact?: boolean }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const action = useCropAction(crop.id)
  const [open, setOpen] = useState<CropAction | 'edit' | null>(null)
  if (!hasPermission(PERMISSIONS.LAND_MANAGE) || crop.season.status === 'CLOSED') return null
  const isOpen = crop.status === 'REGISTERED' || crop.status === 'HARVESTING'
  const size = compact ? 'sm' : 'md'

  return (
    <div className="flex flex-wrap gap-2">
      {isOpen && (
        <Button size={size} variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setOpen('edit')}>
          Edit
        </Button>
      )}
      {crop.status === 'REGISTERED' && (
        <Button size={size} variant="outline" onClick={() => setOpen('start-harvest')}>
          Start harvest
        </Button>
      )}
      {isOpen && (
        <Button size={size} variant="outline" onClick={() => setOpen('complete-harvest')}>
          Harvest complete
        </Button>
      )}
      {crop.status === 'HARVESTED' && (
        <Button size={size} variant="outline" onClick={() => setOpen('reopen')}>
          Reopen harvest
        </Button>
      )}
      {isOpen && (
        <Button size={size} variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setOpen('cancel')}>
          Cancel crop
        </Button>
      )}

      <CropFormDialog open={open === 'edit'} onClose={() => setOpen(null)} land={land} crop={crop} />
      <HarvestDialog
        open={open === 'start-harvest' || open === 'complete-harvest'}
        kind={open === 'start-harvest' ? 'start' : 'complete'}
        crop={crop}
        onClose={() => setOpen(null)}
        onConfirm={async (date, text) => {
          const saved = await action.mutateAsync({ action: open as CropAction, date, text })
          toast.success(`${saved.registration_number} is ${saved.status_label.toLowerCase()}`)
        }}
      />
      <ReasonDialog
        open={open === 'cancel'}
        onClose={() => setOpen(null)}
        title="Cancel crop registration"
        description={`${crop.registration_number} stays in the history as cancelled and its area becomes free again. Crops that already supplied cane cannot be cancelled.`}
        requireText
        tone="danger"
        confirmLabel="Cancel crop"
        onConfirm={async (text) => {
          await action.mutateAsync({ action: 'cancel', text })
          toast.success(`${crop.registration_number} cancelled`)
        }}
      />
      <ReasonDialog
        open={open === 'reopen'}
        onClose={() => setOpen(null)}
        title="Reopen harvest"
        description="Use this when part of the field is still standing. The crop goes back to harvesting."
        requireText
        confirmLabel="Reopen"
        onConfirm={async (text) => {
          await action.mutateAsync({ action: 'reopen', text })
          toast.success(`${crop.registration_number} is harvesting again`)
        }}
      />
    </div>
  )
}

function HarvestDialog({
  open,
  kind,
  crop,
  onClose,
  onConfirm,
}: {
  open: boolean
  kind: 'start' | 'complete'
  crop: CropBrief
  onClose: () => void
  onConfirm: (date: string, text: string) => Promise<void>
}) {
  return (
    <Modal open={open} onClose={onClose} title={kind === 'start' ? 'Start harvest' : 'Harvest complete'} size="sm">
      {open && <HarvestForm kind={kind} crop={crop} onClose={onClose} onConfirm={onConfirm} />}
    </Modal>
  )
}

function HarvestForm({
  kind,
  crop,
  onClose,
  onConfirm,
}: {
  kind: 'start' | 'complete'
  crop: CropBrief
  onClose: () => void
  onConfirm: (date: string, text: string) => Promise<void>
}) {
  const [date, setDate] = useState(today())
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!date) return setError('Choose the date.')
    if (date > today()) return setError('The date cannot be in the future.')
    if (date < crop.planting_date) return setError('The date cannot be before planting.')
    setError(null)
    setBusy(true)
    try {
      await onConfirm(date, text.trim())
      onClose()
    } catch (err) {
      setError(ApiError.from(err).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-sm text-slate-600">
        {kind === 'start'
          ? `${crop.registration_number} moves to harvesting. This also happens automatically when its first cane delivery arrives.`
          : `${crop.registration_number} is marked harvested. Its land is then free for the next crop.`}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <FormField id="harvest-date" label={kind === 'start' ? 'Harvest started on' : 'Harvest finished on'} required>
        <Input id="harvest-date" type="date" value={date} min={crop.planting_date} max={today()} onChange={(e) => setDate(e.target.value)} data-autofocus />
      </FormField>
      <FormField id="harvest-remarks" label="Remarks" hint="Optional.">
        <Textarea id="harvest-remarks" rows={2} value={text} maxLength={500} onChange={(e) => setText(e.target.value)} />
      </FormField>
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {kind === 'start' ? 'Start harvest' : 'Mark harvested'}
        </Button>
      </div>
    </form>
  )
}
