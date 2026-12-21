import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Skeleton } from './Skeleton'
import { EmptyState, ErrorState } from './States'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  className?: string
  headerClassName?: string
}

interface DataTableProps<T> {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string | number
  caption: string
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  empty?: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }
  /** Card rendering for small screens. Falls back to a label/value list built from the columns. */
  mobileCard?: (row: T) => ReactNode
  onRowClick?: (row: T) => void
}

export function DataTable<T>({ columns, rows, rowKey, caption, loading, error, onRetry, empty, mobileCard, onRowClick }: DataTableProps<T>) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />
  if (!loading && rows && rows.length === 0) {
    return <EmptyState title={empty?.title ?? 'Nothing here yet'} description={empty?.description} action={empty?.action} icon={empty?.icon} />
  }

  const skeletonRows = Array.from({ length: 5 }, (_, i) => i)

  return (
    <>
      {/* Desktop / tablet */}
      <div className="relative hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70">
              {columns.map((col) => (
                <th key={col.key} scope="col" className={cn('px-5 py-3 text-xs font-semibold tracking-wide text-slate-500 uppercase', col.headerClassName)}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading
              ? skeletonRows.map((i) => (
                  <tr key={i}>
                    {columns.map((col) => (
                      <td key={col.key} className="px-5 py-4">
                        <Skeleton className="h-4 w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows?.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn('transition-colors', onRowClick ? 'cursor-pointer hover:bg-slate-50' : 'hover:bg-slate-50/50')}
                  >
                    {columns.map((col) => (
                      <td key={col.key} className={cn('px-5 py-3.5 align-middle text-slate-700', col.className)}>
                        {col.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Phones */}
      <ul className="divide-y divide-slate-100 md:hidden" aria-label={caption}>
        {loading
          ? skeletonRows.map((i) => (
              <li key={i} className="space-y-2 px-4 py-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3.5 w-3/4" />
              </li>
            ))
          : rows?.map((row) => (
              <li key={rowKey(row)} className="px-4 py-4">
                {mobileCard ? (
                  mobileCard(row)
                ) : (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                    {columns.map((col) => (
                      <div key={col.key} className="contents">
                        <dt className="text-slate-500">{col.header}</dt>
                        <dd className="min-w-0 text-right text-slate-800">{col.cell(row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
      </ul>
    </>
  )
}
