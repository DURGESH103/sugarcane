import { useState } from 'react'
import { Eye, FileText, Plus } from 'lucide-react'
import { Alert, Button, Card, CardHeader, EmptyState, FormField, Modal, Select, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { useUploadDocument } from '../api'
import { DOCUMENT_HINTS, DOCUMENT_LABELS, DOCUMENT_TYPES, REQUIRED_DOCUMENTS } from '../constants'
import type { DocumentType, FarmerDetail, FarmerDocument } from '../types'
import { formatBytes } from '../upload'
import { DocumentPicker } from './DocumentPicker'
import { DocumentStatusBadge } from './FarmerStatusBadge'
import { ReviewDocumentDialog } from './ReviewDocumentDialog'

export function DocumentsCard({ farmer }: { farmer: FarmerDetail }) {
  const { hasPermission } = useAuth()
  const [viewing, setViewing] = useState<FarmerDocument | null>(null)
  const [uploading, setUploading] = useState(false)
  const canOpen = [PERMISSIONS.FARMERS_VERIFY, PERMISSIONS.FARMERS_UPDATE, PERMISSIONS.FARMERS_APPROVE].some(hasPermission)
  const canReview = hasPermission(PERMISSIONS.FARMERS_VERIFY) && farmer.status !== 'REJECTED'
  const canUpload = hasPermission(PERMISSIONS.FARMERS_UPDATE) && farmer.status !== 'REJECTED'
  const missing = REQUIRED_DOCUMENTS.filter((t) => !farmer.documents.some((d) => d.doc_type === t && d.status !== 'REJECTED'))

  return (
    <Card>
      <CardHeader
        title="Documents"
        description="Identity proof and bank proof are required. Aadhaar cards are not accepted."
        actions={
          canUpload && (
            <Button variant="outline" size="sm" icon={<Plus className="size-4" />} onClick={() => setUploading(true)}>
              Upload
            </Button>
          )
        }
      />
      {missing.length > 0 && farmer.status !== 'REJECTED' && (
        <div className="px-5 pt-4">
          <Alert tone="warning">Missing: {missing.map((t) => DOCUMENT_LABELS[t]).join(', ')}.</Alert>
        </div>
      )}
      {farmer.documents.length ? (
        <ul className="divide-y divide-slate-100">
          {farmer.documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500" aria-hidden="true">
                <FileText className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{doc.doc_type_label}</p>
                <p className="truncate text-xs text-slate-500">
                  {doc.original_name} · {formatBytes(doc.size)} · uploaded {formatDateTime(doc.created_at)}
                </p>
                {doc.status === 'REJECTED' && doc.remarks && <p className="mt-1 text-xs text-red-700">Rejected: {doc.remarks}</p>}
                {doc.status === 'VERIFIED' && doc.reviewed_by_name && (
                  <p className="mt-1 text-xs text-slate-500">
                    Verified by {doc.reviewed_by_name}, {formatDateTime(doc.reviewed_at)}
                  </p>
                )}
              </div>
              <DocumentStatusBadge status={doc.status} />
              {canOpen && (
                <Button
                  variant={canReview && doc.status === 'PENDING' ? 'secondary' : 'ghost'}
                  size="sm"
                  icon={<Eye className="size-4" />}
                  onClick={() => setViewing(doc)}
                >
                  {canReview && doc.status === 'PENDING' ? 'Review' : 'View'}
                  <span className="sr-only"> {doc.doc_type_label}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<FileText className="size-6" />} title="No documents uploaded" />
      )}
      <ReviewDocumentDialog farmerId={farmer.id} farmerName={farmer.full_name} document={viewing} canReview={canReview} onClose={() => setViewing(null)} />
      <UploadDocumentModal farmer={farmer} open={uploading} onClose={() => setUploading(false)} />
    </Card>
  )
}

function UploadDocumentModal({ farmer, open, onClose }: { farmer: FarmerDetail; open: boolean; onClose: () => void }) {
  const toast = useToast()
  const upload = useUploadDocument(farmer.id)
  const [docType, setDocType] = useState<DocumentType>('ID_PROOF')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setFile(null)
    setError(null)
    onClose()
  }
  const submit = async () => {
    if (!file) {
      setError('Choose a file or take a photo.')
      return
    }
    setError(null)
    try {
      await upload.mutateAsync({ docType, file })
      toast.success('Document uploaded', DOCUMENT_LABELS[docType])
      close()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }
  return (
    <Modal
      open={open}
      onClose={close}
      title="Upload document"
      description={farmer.full_name}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={upload.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} loading={upload.isPending}>
            Upload
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <FormField id="upload-type" label="Document type" required>
          <Select id="upload-type" value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)}>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_LABELS[t]}
              </option>
            ))}
          </Select>
        </FormField>
        <DocumentPicker label={DOCUMENT_LABELS[docType]} hint={DOCUMENT_HINTS[docType]} required value={file} onChange={setFile} />
        <p className="text-xs text-slate-500">JPG, PNG or PDF up to 5 MB. Earlier uploads stay in the record.</p>
      </div>
    </Modal>
  )
}
