import { useState } from 'react'
import { Receipt } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardHeader, ErrorState, Pagination, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useOwnLedger, useOwnStatement } from '../api'
import { signedRupees, formatRupees } from '../money'
import { StatementDownload } from '../components/StatementDownload'
import { StatementCard } from './LedgerPage'

/** The farmer's cane payment account: what is due, what was taken off, what was paid. */
export function MyPaymentsPage() {
  const statement = useOwnStatement()
  const [page, setPage] = useState(1)
  const ledger = useOwnLedger(page)

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-slate-900">My payments</h1>
      {statement.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : statement.isError ? (
        <ErrorState message={ApiError.from(statement.error).message} onRetry={() => statement.refetch()} />
      ) : (
        statement.data && <StatementCard s={statement.data} farmerView />
      )}
      <StatementDownload />
      <Card>
        <CardHeader title="Account entries" description="Newest first." />
        {ledger.isLoading ? (
          <div className="p-5">
            <Skeleton className="h-20 w-full" />
          </div>
        ) : !ledger.data?.items.length ? (
          <p className="px-5 py-6 text-sm text-slate-500">Nothing yet. Your cane is credited after it is weighed and priced.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {ledger.data.items.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{l.entry_type_label}</p>
                  <p className="text-xs text-slate-600">{l.description}</p>
                  <p className="text-xs text-slate-500">{formatDate(l.entry_date)}</p>
                  {l.entry_type === 'PAYMENT' && l.payment && (
                    <span className="flex flex-wrap gap-x-3">
                      <Link to={`/farmer/payments/${l.payment}/receipt`} className="text-xs font-medium text-brand-700 hover:underline">
                        Receipt {l.payment_number}
                      </Link>
                      <Link
                        to={`/farmer/help/new?category=PAYMENT&payment=${l.payment}&ref=${encodeURIComponent(l.payment_number ?? '')}`}
                        className="text-xs font-medium text-slate-600 hover:underline"
                      >
                        Report a problem<span className="sr-only"> with payment {l.payment_number}</span>
                      </Link>
                    </span>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-sm font-semibold tabular-nums ${Number(l.amount) >= 0 ? 'text-emerald-800' : 'text-slate-900'}`}>
                    {signedRupees(l.amount)}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">Balance {formatRupees(l.running_balance)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={ledger.data?.pagination} onPageChange={setPage} />
      </Card>
      <p className="flex items-center gap-2 text-xs text-slate-500">
        <Receipt className="size-4" aria-hidden="true" /> Open a payment's receipt from its line above.
      </p>
    </div>
  )
}
