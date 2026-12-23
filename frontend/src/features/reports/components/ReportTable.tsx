import { cn } from '@/lib/cn'
import { formatCell, isNumeric } from '../format'
import type { ReportData } from '../types'

/** The rows of a report with its totals line. Used on screen and in the print view. */
export function ReportTable({ data, dense = false, caption }: { data: ReportData; dense?: boolean; caption: string }) {
  const { columns, rows, totals } = data
  const cell = dense ? 'px-2 py-1' : 'px-3 py-2.5 first:pl-5 last:pr-5'
  return (
    <table className={cn('w-full text-sm', !dense && 'min-w-[720px]')}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className={cn('border-b border-slate-200 text-xs text-slate-500', !dense && 'bg-slate-50/70 uppercase')}>
          {columns.map((c) => (
            <th key={c.key} scope="col" className={cn(cell, 'font-semibold whitespace-nowrap', isNumeric(c.kind) ? 'text-right' : 'text-left')}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.length === 0 && (
          <tr>
            <td colSpan={columns.length} className="px-5 py-10 text-center text-slate-500">
              No records match these filters.
            </td>
          </tr>
        )}
        {rows.map((row, i) => (
          <tr key={i} className={cn(!dense && 'hover:bg-slate-50/50')}>
            {columns.map((c, j) => (
              <td
                key={c.key}
                className={cn(
                  cell,
                  isNumeric(c.kind) ? 'text-right tabular-nums' : 'text-left',
                  j === 0 ? 'font-medium text-slate-900' : 'text-slate-700',
                  c.kind === 'text' && c.key === 'description' && 'min-w-[14rem]',
                )}
              >
                {formatCell(row[c.key], c.kind)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {totals && rows.length > 0 && (
        <tfoot>
          <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
            {columns.map((c, j) => (
              <td key={c.key} className={cn(cell, isNumeric(c.kind) ? 'text-right tabular-nums' : 'text-left')}>
                {c.key in totals ? formatCell(totals[c.key], c.kind) : j === 0 ? 'Total (all pages)' : ''}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  )
}

export function SummaryList({ data }: { data: ReportData }) {
  if (data.summary.length === 0) return null
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {data.summary.map((s) => (
        <div key={s.label} className="rounded-lg border border-slate-200 bg-white px-4 py-3 print:rounded-none print:px-2 print:py-1">
          <dt className="text-xs text-slate-500">{s.label}</dt>
          <dd className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">{formatCell(s.value, s.kind)}</dd>
        </div>
      ))}
    </dl>
  )
}
