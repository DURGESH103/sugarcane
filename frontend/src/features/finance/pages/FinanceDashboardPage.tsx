import { AlertTriangle, BadgeIndianRupee, ClipboardCheck, Landmark, Receipt, Scale, Wallet } from 'lucide-react'
import { Link } from 'react-router'
import { Card, CardHeader, ErrorState, PageHeader, StatCard } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { plural } from '@/lib/format'
import { useFinanceSummary } from '../api'
import { formatRupees } from '../money'

export function FinanceDashboardPage() {
  const summary = useFinanceSummary()
  const s = summary.data
  const approvals = s ? Object.values(s.approvals).reduce((a, b) => a + b, 0) : 0

  return (
    <>
      <PageHeader title="Farmer finance" description="Cane credits, advances, deductions and payments. All figures come from the farmers' ledgers." />
      {summary.isError && <ErrorState message={ApiError.from(summary.error).message} onRetry={() => summary.refetch()} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Payable to farmers"
          value={s ? formatRupees(s.payable.amount) : '—'}
          hint={s ? plural(s.payable.farmers, 'farmer') : undefined}
          icon={<Wallet className="size-5" />}
          loading={summary.isLoading}
        />
        <StatCard
          label="Cane credited this month"
          value={s ? formatRupees(s.credits_this_month) : '—'}
          hint={s ? `All time ${formatRupees(s.totals.cane)}` : undefined}
          icon={<BadgeIndianRupee className="size-5" />}
          tone="accent"
          loading={summary.isLoading}
        />
        <StatCard
          label="Paid this month"
          value={s ? formatRupees(s.paid_this_month) : '—'}
          hint={s ? `${s.payments.approved_waiting_bank} approved, waiting for the bank` : undefined}
          icon={<Landmark className="size-5" />}
          tone="navy"
          loading={summary.isLoading}
        />
        <StatCard
          label="Waiting for approval"
          value={s ? approvals : '—'}
          hint="Rates, advances, deductions, adjustments and payments"
          icon={<ClipboardCheck className="size-5" />}
          tone="amber"
          loading={summary.isLoading}
        />
      </div>

      {s && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Needs attention" />
            <ul className="divide-y divide-slate-100 text-sm">
              <Task to="/finance/calculation?state=READY" icon={<Scale className="size-4" />} label="Deliveries ready to price" count={s.to_price.ready} />
              <Task
                to="/finance/calculation?state=REVISION"
                icon={<Scale className="size-4" />}
                label="Credits to revise (weights or rates changed)"
                count={s.to_price.revision}
              />
              <Task
                to="/finance/calculation?state=RATE_MISSING"
                icon={<AlertTriangle className="size-4" />}
                label="Accepted deliveries without an approved rate"
                count={s.to_price.rate_missing}
                danger
              />
              <Task to="/finance/payments?status=FAILED" icon={<AlertTriangle className="size-4" />} label="Failed payments" count={s.payments.failed} danger />
              <Task
                to="/finance/reconciliation"
                icon={<Receipt className="size-4" />}
                label="Paid payments not yet reconciled"
                count={s.payments.unreconciled}
              />
              <Task
                to="/finance/reconciliation"
                icon={<AlertTriangle className="size-4" />}
                label="Payments that do not match the bank"
                count={s.payments.mismatched}
                danger
              />
            </ul>
          </Card>
          <Card>
            <CardHeader title="Approvals" description="Each must be approved by someone other than the person who prepared it." />
            <ul className="divide-y divide-slate-100 text-sm">
              <Task to="/finance/rates?status=PENDING" icon={<BadgeIndianRupee className="size-4" />} label="Cane rates" count={s.approvals.rates} />
              <Task to="/finance/advances?status=PENDING" icon={<Wallet className="size-4" />} label="Advances" count={s.approvals.advances} />
              <Task to="/finance/deductions?status=PENDING" icon={<Wallet className="size-4" />} label="Deductions" count={s.approvals.deductions} />
              <Task to="/finance/adjustments?status=PENDING" icon={<Wallet className="size-4" />} label="Adjustments" count={s.approvals.adjustments} />
              <Task to="/finance/payments?status=PREPARED" icon={<Landmark className="size-4" />} label="Payments" count={s.approvals.payments} />
            </ul>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title="All farmers' accounts" />
            <dl className="grid gap-x-6 gap-y-3 px-5 py-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <Figure label="Cane credits" value={formatRupees(s.totals.cane)} />
              <Figure label="Adjustments" value={formatRupees(s.totals.adjustments)} />
              <Figure label="Advances" value={formatRupees(Math.abs(Number(s.totals.advances)))} />
              <Figure label="Deductions" value={formatRupees(Math.abs(Number(s.totals.deductions)))} />
              <Figure label="Payments" value={formatRupees(Math.abs(Number(s.totals.payments)))} />
              <Figure label="Farmers owing the factory" value={`${formatRupees(s.farmers_owing.amount)} (${s.farmers_owing.farmers})`} />
            </dl>
          </Card>
        </div>
      )}
    </>
  )
}

function Task({ to, icon, label, count, danger }: { to: string; icon: React.ReactNode; label: string; count: number; danger?: boolean }) {
  return (
    <li>
      <Link to={to} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
        <span className="flex items-center gap-3 text-slate-700">
          <span className="text-slate-400" aria-hidden="true">
            {icon}
          </span>
          {label}
        </span>
        <span className={`font-semibold tabular-nums ${danger && count ? 'text-red-700' : 'text-slate-900'}`}>{count}</span>
      </Link>
    </li>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">{value}</dd>
    </div>
  )
}
