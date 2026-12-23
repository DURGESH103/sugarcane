import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button, MenuItem, Popover, useToast } from '@/components/ui'
import { downloadFile } from '@/features/farmers/api'
import { ApiError } from '@/lib/api'

const FORMATS = [
  { value: 'xlsx', label: 'Excel (.xlsx)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'pdf', label: 'PDF (.pdf)' },
] as const

/** Every row that matches the filters (not only this page), with the factory's details on top. */
export function ExportMenu({ reportKey, params, disabled }: { reportKey: string; params: Record<string, string>; disabled?: boolean }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (format: string) => {
    setBusy(true)
    try {
      await downloadFile(`/reports/${reportKey}/export/`, { ...params, file_format: format }, `${reportKey}.${format}`)
    } catch (error) {
      toast.error('Export failed', ApiError.from(error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover
      label="Export report"
      panelClassName="w-56"
      trigger={(props) => (
        <Button {...props} variant="outline" icon={<Download className="size-4" />} loading={busy} disabled={disabled}>
          Export
        </Button>
      )}
    >
      {(close) => (
        <div className="py-1">
          {FORMATS.map((f) => (
            <MenuItem
              key={f.value}
              onSelect={() => {
                close()
                void run(f.value)
              }}
            >
              {f.label}
            </MenuItem>
          ))}
        </div>
      )}
    </Popover>
  )
}
