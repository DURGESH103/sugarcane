import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeft, Info, MessageSquareWarning, Printer, Scale } from 'lucide-react'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui'
import { formatKg } from '@/features/weighbridge/constants'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { useOwnDelivery } from '../api'
import { DeliveryStatusBadge } from '../components/DeliveryStatusBadge'
import { displayRegistration, formatQuintals } from '../constants'
import type { OwnDeliveryDetail } from '../types'

/** One of the farmer's own deliveries, with the weighment slip once the load has been weighed. */
export function MyDeliveryPage() {
  const id = Number(useParams().id)
  const query = useOwnDelivery(id)
  return (
    <div className="space-y-4">
      <Link to="/farmer/cane?tab=deliveries" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline print:hidden">
        <ArrowLeft className="size-4" aria-hidden="true" /> My deliveries
      </Link>
      {query.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : query.isError ? (
        ApiError.from(query.error).status === 404 ? (
          <Card>
            <EmptyState title="Delivery not found" description="It is not one of your deliveries." />
          </Card>
        ) : (
          <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
        )
      ) : (
        query.data && <DeliveryView d={query.data} />
      )}
    </div>
  )
}

function DeliveryView({ d }: { d: OwnDeliveryDetail }) {
  const navigate = useNavigate()
  const w = d.weighment
  return (
    <>
      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="font-mono text-lg font-semibold text-slate-900">{d.delivery_number}</h1>
              <p className="text-sm text-slate-500">
                {formatDate(d.delivery_date)} · {d.season.name}
              </p>
            </div>
            <DeliveryStatusBadge status={d.status} />
          </div>
          {d.status === 'REJECTED' && d.status_reason && <p className="text-sm text-red-700">Rejected: {d.status_reason}</p>}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Row label="Variety" value={d.variety.name && d.variety.name !== d.variety.code ? `${d.variety.code} · ${d.variety.name}` : d.variety.code} />
            <Row label="Crop" value={d.crop_number || '—'} />
            <Row label="Vehicle" value={d.vehicle_number ? `${displayRegistration(d.vehicle_number)}${d.vehicle_type ? ` (${d.vehicle_type})` : ''}` : '—'} />
            <Row label="Driver" value={d.driver_name || '—'} />
            {d.transporter_name && <Row label="Transporter" value={d.transporter_name} />}
            <Row label="Reached factory" value={d.arrived_at ? formatDateTime(d.arrived_at) : '—'} />
          </dl>
        </CardBody>
      </Card>

      <Card className="receipt">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Scale className="size-5 text-brand-700" aria-hidden="true" /> Weighment slip
            </span>
          }
          description={w ? undefined : d.weighment_status_label}
        />
        {w ? (
          <CardBody className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Row label="Slip number" value={<span className="font-mono">{w.slip_number}</span>} />
              <Row label="Weighbridge" value={w.weighbridge || '—'} />
            </dl>
            <table className="w-full text-sm">
              <caption className="sr-only">Weights</caption>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <th scope="row" className="py-2 text-left font-normal text-slate-500">
                    Loaded (gross)
                    <span className="block text-xs">{formatDateTime(w.gross_at)}</span>
                  </th>
                  <td className="py-2 text-right font-medium tabular-nums">{formatKg(w.gross_kg)}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-2 text-left font-normal text-slate-500">
                    Empty vehicle (tare)
                    <span className="block text-xs">{formatDateTime(w.tare_at)}</span>
                  </th>
                  <td className="py-2 text-right font-medium tabular-nums">− {formatKg(w.tare_kg)}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-3 text-left font-semibold text-slate-900">
                    Net cane
                  </th>
                  <td className="py-3 text-right text-lg font-semibold text-slate-900 tabular-nums">
                    {formatKg(w.net_kg)}
                    <span className="block text-sm font-normal text-slate-500">{formatQuintals(w.net_kg)}</span>
                  </td>
                </tr>
              </tbody>
            </table>
            {d.accepted_weight_kg && d.accepted_weight_kg !== w.net_kg && (
              <p className="text-sm text-slate-700">Accepted for payment: {formatKg(d.accepted_weight_kg)}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {w.manual && <Badge tone="info">Weight entered by the operator</Badge>}
              {w.corrected && <Badge tone="warning">Weight corrected after review</Badge>}
            </div>
            {(w.manual || w.corrected) && (
              <p className="flex gap-2 text-xs text-slate-500">
                <Info className="size-4 shrink-0" aria-hidden="true" />
                {w.corrected
                  ? 'A weight on this slip was changed after a second person checked and approved the correction.'
                  : 'The scale reading was not available, so the operator entered the weight shown on the display.'}
              </p>
            )}
            {w.confirmed_at && <p className="text-xs text-slate-500">Confirmed {formatDateTime(w.confirmed_at)}</p>}
          </CardBody>
        ) : (
          <CardBody>
            <p className="text-sm text-slate-500">The slip appears here after the loaded and empty vehicle have both been weighed.</p>
          </CardBody>
        )}
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row print:hidden">
        {w && (
          <Button variant="outline" icon={<Printer className="size-4" />} onClick={() => window.print()}>
            Print slip
          </Button>
        )}
        <Button
          variant="outline"
          icon={<MessageSquareWarning className="size-4" />}
          onClick={() => navigate(`/farmer/help/new?category=${w ? 'WEIGHMENT' : 'DELIVERY'}&delivery=${d.id}`)}
        >
          Report a problem with this delivery
        </Button>
      </div>
    </>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value}</dd>
    </div>
  )
}
