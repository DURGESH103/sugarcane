import { useState } from 'react'
import { FileDown, FileSpreadsheet } from 'lucide-react'
import { Button, useToast } from '@/components/ui'
import { downloadFile } from '@/features/farmers/api'
import { ApiError } from '@/lib/api'

interface Props {
  /** Staff: the farmer whose statement to download. Leave out for the signed-in farmer's own. */
  farmerId?: number
  season?: number
}

/** Statement of account as a PDF (to keep or print) or a CSV (to open in a spreadsheet). */
export function StatementDownload({ farmerId, season }: Props) {
  const toast = useToast()
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null)
  const url = farmerId ? `/finance/farmers/${farmerId}/statement/download/` : '/farmer/me/statement/'

  const get = async (format: 'pdf' | 'csv') => {
    setBusy(format)
    try {
      await downloadFile(url, { file_format: format, season }, `statement.${format}`)
    } catch (error) {
      toast.error('Statement not downloaded', ApiError.from(error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" icon={<FileDown className="size-4" />} loading={busy === 'pdf'} disabled={!!busy} onClick={() => void get('pdf')}>
        Statement PDF
      </Button>
      <Button
        variant="outline"
        size="sm"
        icon={<FileSpreadsheet className="size-4" />}
        loading={busy === 'csv'}
        disabled={!!busy}
        onClick={() => void get('csv')}
      >
        Statement CSV
      </Button>
    </div>
  )
}
