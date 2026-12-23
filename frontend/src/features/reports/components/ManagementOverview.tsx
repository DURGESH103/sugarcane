import { useState } from 'react'
import { BadgeIndianRupee, ClipboardCheck, Landmark, Scale, Sprout, Truck, Users, Wheat } from 'lucide-react'
import { Link } from 'react-router'
import { SimpleBarChart } from '@/components/charts/SimpleBarChart'
import { Badge, Card, CardBody, CardHeader, ErrorState, StatCard } from '@/components/ui'
import { formatRupees } from '@/features/finance/money'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { useOverview } from '../api'
import type { Overview } from '../types'

const count = new Intl.NumberFormat('en-IN')
const qtl = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qtlShort = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })
const quintals = (v: string | number) => `${qtl.format(Number(v))} qtl`

/**
 * Factory-wide figures for managers and staff, each section shown only to roles that may see it.
 * Every number comes from the overview endpoint (database totals); nothing is estimated here.
 */
export function ManagementOverview() {
  const overview = useOverview()
  if (overview.isError) return <ErrorState message={ApiError.from(overview.error).message} onRetry={() => overview.refetch()} />
  const d = overview.data
  const loading = overview.isLoading
  if (d && !d.farmers && !d.cane && !d.weighbridge && !d.finance) return null
  return (
    <div className="mb-6 space-y-6">
      <KeyFigures data={d} loading={loading} />
      {d?.cane && <CaneCharts cane={d.cane} season={d.season?.name ?? null} financialYear={d.financial_year} />}
      {(d?.weighbridge || d?.finance) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {d.weighbridge && <WeighbridgeCard w={d.weighbridge} />}
          {d.finance && <FinanceCard f={d.finance} />}
        </div>
      )}
    </div>
  )
}

function KeyFigures({ data: d, loading }: { data?: Overview; loading: boolean }) {
  const tiles = []
  if (loading || d?.farmers) {
    tiles.push(
      <StatCard
        key="farmers"
        label="Active farmers"
        value={d?.farmers ? count.format(d.farmers.active) : '—'}
        loading={loading}
        icon={<Users className="size-5" />}
        hint={d?.farmers && `${count.format(d.farmers.total)} registered · ${count.format(d.farmers.registered_this_month)} this month`}
      />,
      <StatCard
        key="pending"
        label="Pending registrations"
        value={d?.farmers ? count.format(d.farmers.pending + d.farmers.verified) : '—'}
        loading={loading}
        tone="amber"
        icon={<ClipboardCheck className="size-5" />}
        hint={d?.farmers && (d.farmers.verified ? `${count.format(d.farmers.verified)} verified, waiting for approval` : 'Waiting for review')}
      />,
    )
  }
  if (d?.cane) {
    tiles.push(
      <StatCard
        key="today"
        label="Cane received today"
        value={quintals(d.cane.today.quintals)}
        tone="accent"
        icon={<Wheat className="size-5" />}
        hint={`${count.format(d.cane.today.deliveries)} deliveries · ${count.format(d.cane.at_gate)} at the gate now`}
      />,
      <StatCard
        key="month"
        label="This month"
        value={quintals(d.cane.this_month.quintals)}
        icon={<Truck className="size-5" />}
        hint={`${count.format(d.cane.this_month.deliveries)} deliveries`}
      />,
    )
  }
  if (d?.finance) {
    tiles.push(
      <StatCard
        key="payable"
        label="Total payable"
        value={formatRupees(d.finance.payable.amount)}
        tone="navy"
        icon={<BadgeIndianRupee className="size-5" />}
        hint={`${count.format(d.finance.payable.farmers)} farmers · ${formatRupees(d.finance.in_payment)} in payment`}
      />,
    )
  }
  if (tiles.length === 0) return null
  return (
    <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {tiles}
    </section>
  )
}

function CaneCharts({ cane, season, financialYear }: { cane: NonNullable<Overview['cane']>; season: string | null; financialYear: string }) {
  const daily = cane.daily.map((p) => ({ key: p.date, label: formatDate(p.date).replace(/ \d{4}$/, ''), value: Number(p.quintals) }))
  const monthly = cane.monthly.map((m) => ({ key: m.month, label: m.label.replace(' 20', " '"), value: Number(m.quintals) }))
  const villages = cane.villages.rows.map((r) => ({ key: r.village, label: r.village, value: Number(r.quintals) }))
  const scope = cane.villages.scope === 'season' && season ? `season ${season}` : `financial year ${financialYear}`
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader
          title="Cane received, last 30 days"
          description="Accepted weight in quintals, on the day the weighment was confirmed."
          actions={
            <Link to="/reports/farmer-supply" className="text-sm font-medium text-brand-700 hover:underline">
              Supply report
            </Link>
          }
        />
        <CardBody>
          <SimpleBarChart
            data={daily}
            valueLabel="Quintals"
            format={(v) => qtlShort.format(v)}
            ariaLabel="Cane received per day for the last 30 days, in quintals"
          />
          <TableToggle
            caption="Cane received per day"
            head={['Date', 'Deliveries', 'Quintals']}
            rows={cane.daily.filter((p) => p.deliveries > 0).map((p) => [formatDate(p.date), count.format(p.deliveries), qtl.format(Number(p.quintals))])}
            empty="No cane was received in the last 30 days."
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Top villages" description={`Cane received, ${scope}.`} />
        <CardBody>
          {villages.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No cane received yet.</p>
          ) : (
            <SimpleBarChart
              data={villages}
              layout="horizontal-bars"
              valueLabel="Quintals"
              format={(v) => qtlShort.format(v)}
              height={Math.max(160, villages.length * 30)}
              ariaLabel={`Cane received by village, ${scope}, in quintals`}
            />
          )}
          {cane.villages.other_villages > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              {count.format(cane.villages.other_villages)} other villages: {quintals(cane.villages.other_quintals)}
            </p>
          )}
          <TableToggle
            caption="Cane received by village"
            head={['Village', 'Farmers', 'Quintals']}
            rows={cane.villages.rows.map((r) => [r.village, count.format(r.farmers), qtl.format(Number(r.quintals))])}
            empty="No cane received yet."
          />
        </CardBody>
      </Card>
      <Card className="xl:col-span-3">
        <CardHeader
          title={`Financial year ${financialYear}, month by month`}
          description={`${quintals(cane.financial_year.quintals)} from ${count.format(cane.financial_year.deliveries)} deliveries so far${
            cane.season ? ` · season ${season}: ${quintals(cane.season.quintals)}` : ''
          }.`}
          actions={
            <Link to="/reports/monthly-procurement" className="text-sm font-medium text-brand-700 hover:underline">
              Monthly report
            </Link>
          }
        />
        <CardBody>
          <SimpleBarChart
            data={monthly}
            valueLabel="Quintals"
            height={200}
            format={(v) => qtlShort.format(v)}
            ariaLabel={`Cane received per month in financial year ${financialYear}, in quintals`}
          />
          <TableToggle
            caption="Cane received per month"
            head={['Month', 'Deliveries', 'Quintals']}
            rows={cane.monthly.map((m) => [m.label, count.format(m.deliveries), qtl.format(Number(m.quintals))])}
            empty="No months yet."
          />
        </CardBody>
      </Card>
    </div>
  )
}

function TableToggle({ caption, head, rows, empty }: { caption: string; head: string[]; rows: string[][]; empty: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3">
      <button type="button" className="text-xs font-medium text-brand-700 hover:underline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide the numbers' : 'Show as a table'}
      </button>
      {open &&
        (rows.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">{empty}</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                {head.map((h, i) => (
                  <th key={h} scope="col" className={`py-1.5 font-semibold ${i === 0 ? 'text-left' : 'text-right'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r[0]}>
                  {r.map((c, i) => (
                    <td key={i} className={`py-1.5 ${i === 0 ? 'text-left text-slate-700' : 'text-right text-slate-900 tabular-nums'}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warning' }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
      <dt className="text-slate-600">{label}</dt>
      <dd className="font-medium text-slate-900 tabular-nums">{tone ? <Badge tone={tone}>{value}</Badge> : value}</dd>
    </div>
  )
}

function WeighbridgeCard({ w }: { w: NonNullable<Overview['weighbridge']> }) {
  return (
    <Card>
      <CardHeader
        title="Weighbridge today"
        actions={
          <Link to="/reports/weighbridge" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
            <Scale className="size-4" aria-hidden="true" /> Activity report
          </Link>
        }
      />
      <dl className="divide-y divide-slate-100">
        <Row label="Weighments completed" value={count.format(w.completed_today)} />
        <Row label="Net cane weighed" value={quintals(w.net_today_quintals)} />
        <Row label="Weighed by hand (manual)" value={count.format(w.manual_today)} />
        <Row label="Vehicles being weighed now" value={count.format(w.in_progress)} />
        <Row label="Corrections waiting for approval" value={count.format(w.corrections_pending)} tone={w.corrections_pending ? 'warning' : undefined} />
        <Row
          label="Weighbridges connected"
          value={`${count.format(w.devices_connected)} of ${count.format(w.devices_active)}`}
          tone={w.devices_active > 0 && w.devices_connected < w.devices_active ? 'warning' : undefined}
        />
      </dl>
    </Card>
  )
}

function FinanceCard({ f }: { f: NonNullable<Overview['finance']> }) {
  return (
    <Card>
      <CardHeader
        title="Farmer payments"
        actions={
          <Link to="/reports/pending-payments" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
            <Landmark className="size-4" aria-hidden="true" /> Pending payments
          </Link>
        }
      />
      <dl className="divide-y divide-slate-100">
        <Row label="Owed to farmers" value={formatRupees(f.payable.amount)} />
        <Row label="Paid this month" value={formatRupees(f.paid_this_month)} />
        {f.paid_this_season !== null && <Row label="Paid this season" value={formatRupees(f.paid_this_season)} />}
        <Row label="Paid in total" value={formatRupees(f.paid_total)} />
        <Row
          label={`Open payments (${count.format(f.open_payments.waiting_approval)} to approve, ${count.format(f.open_payments.waiting_bank)} at the bank)`}
          value={formatRupees(f.open_payments.amount)}
        />
        <Row label="Failed payments" value={count.format(f.failed)} tone={f.failed ? 'danger' : undefined} />
      </dl>
      <div className="flex items-center gap-2 px-5 py-3 text-xs text-slate-500">
        <Sprout className="size-4" aria-hidden="true" /> Balances come from the farmer ledger.
      </div>
    </Card>
  )
}
