import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Card, CardBody } from '@/components/ui'
import { DocumentStatusBadge, FarmerStatusBadge } from '@/features/farmers/components/FarmerStatusBadge'
import { formatDateTime } from '@/lib/format'
import type { ApplicationSummary } from '../types'

const NEXT_STEP: Record<ApplicationSummary['status'], string> = {
  PENDING: 'The factory office is checking your documents and bank details. You will get an SMS when there is a decision.',
  VERIFIED: 'Your details have been checked. The application is waiting for final approval. You will get an SMS.',
  APPROVED: 'You are registered. Sign in to the farmer portal with your mobile number.',
  REJECTED: 'Your application was not accepted. You can register again with corrected details.',
  SUSPENDED: 'Your account is suspended. Contact the cane development office.',
}

export function ApplicationSummaryCard({ application }: { application: ApplicationSummary }) {
  const Icon = application.status === 'APPROVED' ? CheckCircle2 : application.status === 'REJECTED' || application.status === 'SUSPENDED' ? XCircle : Clock
  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex items-start gap-3">
          <Icon
            className={`size-8 shrink-0 ${application.status === 'APPROVED' ? 'text-emerald-600' : application.status === 'REJECTED' || application.status === 'SUSPENDED' ? 'text-red-600' : 'text-amber-500'}`}
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <FarmerStatusBadge status={application.status} />
            <p className="text-sm text-slate-600">{NEXT_STEP[application.status]}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div>
            <dt className="text-slate-500">{application.farmer_code ? 'Farmer ID' : 'Application no.'}</dt>
            <dd className="font-mono text-base font-semibold text-slate-900">{application.farmer_code ?? application.application_ref}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Submitted</dt>
            <dd className="text-slate-900">{formatDateTime(application.registered_at)}</dd>
          </div>
        </dl>
        {application.reason && (
          <Alert tone="danger" title="Reason">
            {application.reason}
          </Alert>
        )}
        {application.documents.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Documents</h2>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {application.documents.map((d, i) => (
                <li key={`${d.doc_type}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <span className="text-slate-800">{d.label}</span>
                  <DocumentStatusBadge status={d.status} />
                  {d.status === 'REJECTED' && d.remarks && <p className="w-full text-xs text-red-700">{d.remarks}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {application.status !== 'REJECTED' && application.documents.some((d) => d.status === 'REJECTED') && (
          <Alert tone="warning">Take the corrected document to the cane development office, or upload it from the farmer portal after approval.</Alert>
        )}
        {application.status === 'APPROVED' && (
          <Link
            to="/farmer/login"
            className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-700 font-medium text-white hover:bg-brand-800"
          >
            Sign in to the farmer portal
          </Link>
        )}
      </CardBody>
    </Card>
  )
}
