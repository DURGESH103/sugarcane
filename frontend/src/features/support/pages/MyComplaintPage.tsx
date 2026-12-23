import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, CheckCircle2, RotateCcw, Send } from 'lucide-react'
import { Alert, Button, Card, CardBody, ConfirmDialog, EmptyState, ErrorState, FormField, ReasonDialog, Skeleton, Textarea, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { ownAttachmentUrl, useCloseComplaint, useHelp, useOwnComplaint, useReopenComplaint, useReplyToComplaint } from '../api'
import { AttachmentsPicker } from '../components/AttachmentsPicker'
import { ComplaintStatusBadge } from '../components/ComplaintStatusBadge'
import { ComplaintThread } from '../components/ComplaintThread'
import { isOpenStatus } from '../constants'
import type { ComplaintDetail } from '../types'

export function MyComplaintPage() {
  const id = Number(useParams().id)
  const query = useOwnComplaint(id)
  return (
    <div className="space-y-4">
      <Link to="/farmer/help" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Help
      </Link>
      {query.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        ApiError.from(query.error).status === 404 ? (
          <Card>
            <EmptyState title="Complaint not found" description="It may have been raised from another account." />
          </Card>
        ) : (
          <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
        )
      ) : (
        query.data && <ComplaintView complaint={query.data} />
      )}
    </div>
  )
}

function ComplaintView({ complaint }: { complaint: ComplaintDetail }) {
  const toast = useToast()
  const reopenDays = useHelp().data?.reopen_days
  const reopen = useReopenComplaint(complaint.id)
  const close = useCloseComplaint(complaint.id)
  const [reopening, setReopening] = useState(false)
  const [closing, setClosing] = useState(false)

  return (
    <>
      <Card>
        <CardBody className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h1 className="text-lg font-semibold text-slate-900">{complaint.subject}</h1>
            <ComplaintStatusBadge status={complaint.status} />
          </div>
          <p className="text-sm text-slate-500">
            <span className="font-mono">{complaint.number}</span> · {complaint.category_label} · raised {formatDate(complaint.created_at)}
          </p>
          {complaint.delivery && (
            <p className="text-sm">
              About delivery{' '}
              <Link to={`/farmer/cane/deliveries/${complaint.delivery}`} className="font-mono font-medium text-brand-700 hover:underline">
                {complaint.delivery_number}
              </Link>
            </p>
          )}
          {complaint.payment && (
            <p className="text-sm">
              About payment{' '}
              <Link to={`/farmer/payments/${complaint.payment}/receipt`} className="font-mono font-medium text-brand-700 hover:underline">
                {complaint.payment_number}
              </Link>
            </p>
          )}
        </CardBody>
      </Card>

      <ComplaintThread complaint={complaint} reader="farmer" fileUrl={(a) => ownAttachmentUrl(complaint.id, a)} />

      {complaint.status === 'RESOLVED' && (
        <Card>
          <CardBody className="space-y-3">
            <p className="text-sm text-slate-700">The office marked this complaint as resolved. Is the problem solved?</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button icon={<CheckCircle2 className="size-4" />} onClick={() => setClosing(true)}>
                Yes, close it
              </Button>
              {complaint.can_reopen ? (
                <Button variant="outline" icon={<RotateCcw className="size-4" />} onClick={() => setReopening(true)}>
                  No, still not right
                </Button>
              ) : (
                <p className="text-sm text-slate-500">It can no longer be reopened. Raise a new complaint if you still need help.</p>
              )}
            </div>
            {complaint.can_reopen && reopenDays && <p className="text-xs text-slate-500">You can reopen it up to {reopenDays} days after it was resolved.</p>}
          </CardBody>
        </Card>
      )}

      {isOpenStatus(complaint.status) && <ReplyBox complaintId={complaint.id} />}

      {complaint.status === 'CLOSED' && <Alert tone="info">This complaint is closed. If you still need help, raise a new one from the Help page.</Alert>}

      <ReasonDialog
        open={reopening}
        onClose={() => setReopening(false)}
        title="Reopen the complaint"
        description="Tell the office what is still not right. They will look at it again."
        label="What is still wrong?"
        requireText
        confirmLabel="Reopen"
        onConfirm={async (reason) => {
          await reopen.mutateAsync(reason)
          toast.success('Complaint reopened')
        }}
      />
      <ConfirmDialog
        open={closing}
        tone="primary"
        title="Close the complaint?"
        message="Close it if your problem is solved. A closed complaint cannot be replied to."
        confirmLabel="Close complaint"
        loading={close.isPending}
        onCancel={() => setClosing(false)}
        onConfirm={async () => {
          try {
            await close.mutateAsync()
            toast.success('Complaint closed', 'Thank you for letting us know.')
          } catch (error) {
            toast.error(ApiError.from(error).message)
          } finally {
            setClosing(false)
          }
        }}
      />
    </>
  )
}

function ReplyBox({ complaintId }: { complaintId: number }) {
  const toast = useToast()
  const reply = useReplyToComplaint(complaintId)
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)

  const send = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!body.trim() && !files.length) {
      setError('Write a message or attach a file.')
      return
    }
    setError(null)
    try {
      await reply.mutateAsync({ body: body.trim(), files })
      setBody('')
      setFiles([])
      toast.success('Reply sent')
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  return (
    <Card>
      <CardBody>
        <form onSubmit={send} noValidate className="space-y-3" aria-label="Reply">
          <FormField id="reply-body" label="Add a message" error={error ?? undefined}>
            <Textarea
              id="reply-body"
              rows={3}
              maxLength={3000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              invalid={!!error}
              aria-describedby={error ? 'reply-body-error' : undefined}
            />
          </FormField>
          <AttachmentsPicker value={files} onChange={setFiles} disabled={reply.isPending} />
          <div className="flex justify-end">
            <Button type="submit" icon={<Send className="size-4" />} loading={reply.isPending}>
              Send
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}
