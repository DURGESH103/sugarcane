import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Pagination as PaginationMeta } from '@/lib/api'
import { Button } from './Button'

export function Pagination({ meta, onPageChange, disabled }: { meta?: PaginationMeta; onPageChange: (page: number) => void; disabled?: boolean }) {
  if (!meta || meta.total === 0) return null
  const from = (meta.page - 1) * meta.page_size + 1
  const to = Math.min(meta.page * meta.page_size, meta.total)
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:px-5">
      <p className="text-sm text-slate-500">
        <span className="hidden sm:inline">Showing </span>
        <span className="font-medium text-slate-700 tabular-nums">
          {from}–{to}
        </span>{' '}
        of <span className="font-medium text-slate-700 tabular-nums">{meta.total}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          icon={<ChevronLeft className="size-4" />}
          disabled={disabled || meta.page <= 1}
          onClick={() => onPageChange(meta.page - 1)}
          aria-label="Previous page"
        >
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <span className="text-sm text-slate-500 tabular-nums" aria-current="page">
          {meta.page} / {meta.total_pages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || meta.page >= meta.total_pages}
          onClick={() => onPageChange(meta.page + 1)}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  )
}
