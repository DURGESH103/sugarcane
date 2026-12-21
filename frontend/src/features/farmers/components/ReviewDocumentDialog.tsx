import { useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { Alert, Button, FormField, Textarea, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { formatBytes } from '../upload'
import { documentFileUrl, useReviewDocument } from '../api'
import { DocumentStatusBadge } from './FarmerStatusBadge'
import { DocumentViewer } from './DocumentViewer'
import type { FarmerDocument } from '../types'

interface Props {
  farmerId: number
  farmerName: string
  document: FarmerDocument | null
  /** Show the verify/reject controls. */
  canReview: boolean
  onClose: () => void
  onReviewed?: (doc: FarmerDocument) => void
}

/** Shows a document beside its review controls. A rejection needs a reason the farmer will see. */
export function ReviewDocumentDialog({ farmerId, farmerName, document, canReview, onClose, onReviewed }: Props) {
  const toast = useToast()
  const review = useReviewDocument()
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setRemarks('')
    setError(null)
    onClose()
  }

  const submit = async (status: 'VERIFIED' | 'REJECTED') => {
    if (!document) return
    if (status === 'REJECTED' && remarks.trim().length < 5) {
      setError('Tell the farmer what is wrong (at least 5 characters).')
      return
    }
    setError(null)
    try {
      const doc = await review.mutateAsync({ farmerId, docId: document.id, status, remarks: remarks.trim() })
      toast.success(status === 'VERIFIED' ? 'Document verified' : 'Document rejected', `${doc.doc_type_label} of ${farmerName}.`)
      onReviewed?.(doc)
      close()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  const reviewable = canReview && document?.status === 'PENDING'
  return (
    <DocumentViewer
      url={document ? documentFileUrl(farmerId, document.id) : null}
      title={document ? `${document.doc_type_label} · ${farmerName}` : ''}
      fileName={document?.original_name}
      onClose={close}
      footer={
        reviewable ? (
          <>
            <Button variant="outline" onClick={close} disabled={review.isPending}>
              Close
            </Button>
            <Button
              variant="danger"
              icon={<XCircle className="size-4" />}
              loading={review.isPending && review.variables?.status === 'REJECTED'}
              disabled={review.isPending}
              onClick={() => submit('REJECTED')}
            >
              Reject
            </Button>
            <Button
              icon={<CheckCircle2 className="size-4" />}
              loading={review.isPending && review.variables?.status === 'VERIFIED'}
              disabled={review.isPending}
              onClick={() => submit('VERIFIED')}
            >
              Verify
            </Button>
          </>
        ) : undefined
      }
    >
      {document && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <DocumentStatusBadge status={document.status} />
            <span>
              {document.original_name} · {formatBytes(document.size)}
            </span>
          </div>
          {document.status !== 'PENDING' && document.remarks && (
            <p className="text-slate-600">
              <span className="font-medium text-slate-800">Remarks:</span> {document.remarks}
            </p>
          )}
          {reviewable && (
            <>
              {error && <Alert tone="danger">{error}</Alert>}
              <FormField id="doc-remarks" label="Remarks" hint="Required when rejecting. The farmer sees this message.">
                <Textarea id="doc-remarks" rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </FormField>
            </>
          )}
        </div>
      )}
    </DocumentViewer>
  )
}
