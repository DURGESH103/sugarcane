import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ChevronRight, Clock, Mail, MapPin, MessageSquarePlus, MessagesSquare, Phone } from 'lucide-react'
import { Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Pagination, Skeleton } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import { useHelp, useOwnComplaints } from '../api'
import { ComplaintStatusBadge } from '../components/ComplaintStatusBadge'

/** Help: how to reach the factory, the farmer's complaints, and answers about using the portal. */
export function HelpPage() {
  const navigate = useNavigate()
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Help</h1>
        <Button icon={<MessageSquarePlus className="size-4" />} onClick={() => navigate('/farmer/help/new')}>
          Raise a complaint
        </Button>
      </div>
      <MyComplaints />
      <ContactCard />
      <Faqs />
    </div>
  )
}

function MyComplaints() {
  const [page, setPage] = useState(1)
  const query = useOwnComplaints(page)
  return (
    <Card>
      <CardHeader title="My complaints" description="Replies from the factory office appear here and as a notification." />
      {query.isLoading ? (
        <div className="p-5">
          <Skeleton className="h-16 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
      ) : !query.data?.items.length ? (
        <EmptyState
          icon={<MessagesSquare className="size-6" />}
          title="No complaints"
          description="If something about a weighment, payment or your record looks wrong, raise a complaint and the office will answer here."
        />
      ) : (
        <>
          <ul className="divide-y divide-slate-100">
            {query.data.items.map((c) => (
              <li key={c.id}>
                <Link to={`/farmer/help/complaints/${c.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[15px] font-medium text-slate-900">
                      {c.unread_by_farmer && <span className="size-2 shrink-0 rounded-full bg-brand-600" aria-label="New reply" role="img" />}
                      <span className="truncate">{c.subject}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {c.number} · {c.category_label} · {formatRelative(c.last_activity_at)}
                    </p>
                  </div>
                  <ComplaintStatusBadge status={c.status} />
                  <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <Pagination meta={query.data.pagination} onPageChange={setPage} disabled={query.isFetching} />
        </>
      )}
    </Card>
  )
}

function ContactCard() {
  const help = useHelp()
  const contact = help.data?.contact
  if (help.isLoading) return <Skeleton className="h-32 w-full" />
  if (help.isError) return <ErrorState message={ApiError.from(help.error).message} onRetry={() => help.refetch()} />
  if (!contact) return null
  const empty = !contact.phone && !contact.alternate_phone && !contact.email && !contact.address && !contact.office_hours
  return (
    <Card>
      <CardHeader title="Contact the factory" />
      <CardBody className="space-y-3 text-sm">
        {empty ? (
          <p className="text-slate-500">The factory has not added its contact details yet. Visit the cane development office.</p>
        ) : (
          <>
            {[contact.phone, contact.alternate_phone].filter(Boolean).map((phone) => (
              <a key={phone} href={`tel:${phone.replace(/\s+/g, '')}`} className="flex items-center gap-3 font-medium text-brand-800 hover:underline">
                <Phone className="size-5 text-brand-700" aria-hidden="true" /> {phone}
              </a>
            ))}
            {contact.email && (
              <a href={`mailto:${contact.email}`} className="flex items-center gap-3 font-medium text-brand-800 hover:underline">
                <Mail className="size-5 text-brand-700" aria-hidden="true" /> {contact.email}
              </a>
            )}
            {contact.address && (
              <p className="flex items-start gap-3 text-slate-700">
                <MapPin className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="whitespace-pre-line">{contact.address}</span>
              </p>
            )}
            {contact.office_hours && (
              <p className="flex items-start gap-3 text-slate-700">
                <Clock className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="whitespace-pre-line">{contact.office_hours}</span>
              </p>
            )}
          </>
        )}
        {contact.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 whitespace-pre-line text-slate-600">{contact.notes}</p>}
      </CardBody>
    </Card>
  )
}

function Faqs() {
  const help = useHelp()
  const faqs = help.data?.faqs ?? []
  if (!faqs.length) return null
  return (
    <Card>
      <CardHeader title="Questions about this app" />
      <div className="divide-y divide-slate-100">
        {faqs.map((f) => (
          <details key={f.id} className="group px-4 py-1">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-[15px] font-medium text-slate-900">
              {f.question}
              <ChevronRight className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" aria-hidden="true" />
            </summary>
            <p className="pb-3 text-sm whitespace-pre-line text-slate-600">{f.answer}</p>
          </details>
        ))}
      </div>
    </Card>
  )
}
