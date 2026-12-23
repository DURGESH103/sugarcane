import { useState } from 'react'
import { ArrowRightLeft, Lock, Paperclip } from 'lucide-react'
import { DocumentViewer } from '@/features/farmers/components/DocumentViewer'
import { formatBytes } from '@/features/farmers/upload'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import type { ComplaintAttachment, ComplaintDetail } from '../types'

interface Props {
  complaint: ComplaintDetail
  /** API path of an attachment (farmer and staff use different, separately protected paths). */
  fileUrl: (attachmentId: number) => string
  /** Whose words sit on the right-hand side, like a chat: the reader's own. */
  reader: 'farmer' | 'staff'
}

/** Every message in order (the first is the complaint itself), with status changes and attachments in place. */
export function ComplaintThread({ complaint, fileUrl, reader }: Props) {
  const [viewing, setViewing] = useState<ComplaintAttachment | null>(null)
  const byMessage = new Map<number | null, ComplaintAttachment[]>()
  for (const a of complaint.attachments) byMessage.set(a.message, [...(byMessage.get(a.message) ?? []), a])

  const files = (list: ComplaintAttachment[] | undefined) =>
    list?.length ? (
      <ul className="mt-2 flex flex-wrap gap-2">
        {list.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => setViewing(a)}
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Paperclip className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{a.original_name}</span>
              <span className="font-normal text-slate-500">{formatBytes(a.size)}</span>
            </button>
          </li>
        ))}
      </ul>
    ) : null

  const ownSide = (fromFarmer: boolean) => (reader === 'farmer' ? fromFarmer : !fromFarmer)

  return (
    <>
      <ol className="space-y-3" aria-label="Conversation">
        {complaint.messages.map((m) => {
          if (!m.body && m.status_change) {
            return (
              <li key={m.id} className="flex justify-center">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
                  <ArrowRightLeft className="size-3.5" aria-hidden="true" />
                  {m.author_label}: {m.status_change_label} · {formatDateTime(m.created_at)}
                </p>
              </li>
            )
          }
          const own = ownSide(m.from_farmer)
          return (
            <li key={m.id} className={cn('flex', own ? 'justify-end' : 'justify-start')}>
              <Bubble own={own} internal={m.internal} author={reader === 'farmer' && m.from_farmer ? 'You' : m.author_label} at={m.created_at}>
                {m.body && <p className="whitespace-pre-line">{m.body}</p>}
                {m.status_change && <p className="mt-1 text-xs font-medium opacity-80">Marked {m.status_change_label.toLowerCase()}</p>}
                {files(byMessage.get(m.id))}
              </Bubble>
            </li>
          )
        })}
      </ol>
      {files(byMessage.get(null))}
      <DocumentViewer
        url={viewing ? fileUrl(viewing.id) : null}
        title={viewing?.original_name ?? ''}
        fileName={viewing?.original_name}
        onClose={() => setViewing(null)}
      />
    </>
  )
}

function Bubble({ own, internal, author, at, children }: { own: boolean; internal?: boolean; author: string; at: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'max-w-[88%] rounded-2xl px-4 py-3 text-sm sm:max-w-[75%]',
        internal
          ? 'border border-dashed border-amber-300 bg-amber-50 text-amber-950'
          : own
            ? 'bg-brand-50 text-slate-900'
            : 'border border-slate-200 bg-white text-slate-900',
      )}
    >
      <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
        <span className="font-medium text-slate-700">{author}</span>
        <span>{formatDateTime(at)}</span>
        {internal && (
          <span className="inline-flex items-center gap-1 font-medium text-amber-800">
            <Lock className="size-3" aria-hidden="true" /> Internal note, not shown to the farmer
          </span>
        )}
      </p>
      {children}
    </div>
  )
}
