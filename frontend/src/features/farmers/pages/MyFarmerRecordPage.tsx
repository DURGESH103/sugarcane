import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Eye, FilePenLine, FileText, Pencil, Plus } from 'lucide-react'
import type { z } from 'zod'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Card,
  CardBody,
  CardHeader,
  DialogFooter,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  Modal,
  Select,
  Skeleton,
  describedBy,
  useToast,
} from '@/components/ui'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { formatDate, formatDateTime, maskMobile } from '@/lib/format'
import { ownDocumentFileUrl, useCancelChangeRequest, useOwnChangeRequests, useOwnFarmerProfile, useUpdateOwnProfile, useUploadOwnDocument } from '../api'
import { ChangeRequestForm } from '../components/ChangeRequestForm'
import { ChangeSummary } from '../components/ChangeSummary'
import { DocumentPicker } from '../components/DocumentPicker'
import { DocumentViewer } from '../components/DocumentViewer'
import { DocumentStatusBadge, FarmerStatusBadge } from '../components/FarmerStatusBadge'
import { CHANGE_STATUS_TONES, DOCUMENT_HINTS, DOCUMENT_LABELS, DOCUMENT_TYPES } from '../constants'
import { contactUpdateSchema } from '../schemas'
import type { ChangeRequest, DocumentType, OwnFarmerProfile } from '../types'

/** The farmer's own registration record: read-only details, editable contact details, documents. */
export function MyFarmerRecordPage() {
  const query = useOwnFarmerProfile()
  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (query.isError) {
    const error = ApiError.from(query.error)
    return (
      <Card>
        {error.status === 404 ? (
          <EmptyState title="No farmer record yet" description="Your account is not linked to a grower registration. Contact the cane development office." />
        ) : (
          <ErrorState message={error.message} onRetry={() => query.refetch()} />
        )}
      </Card>
    )
  }
  return query.data ? <RecordView profile={query.data} /> : null
}

function RecordView({ profile }: { profile: OwnFarmerProfile }) {
  const [editing, setEditing] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const requests = useOwnChangeRequests()
  const pending = requests.data?.find((r) => r.status === 'PENDING')
  const [uploading, setUploading] = useState(false)
  const [viewing, setViewing] = useState<OwnFarmerProfile['documents'][number] | null>(null)
  const bank = profile.bank_account
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-semibold text-slate-900">{profile.full_name}</h1>
            <FarmerStatusBadge status={profile.status} />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-slate-500">Farmer ID</dt>
              <dd className="font-mono text-lg font-semibold text-slate-900">{profile.farmer_code ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Registered since</dt>
              <dd className="text-slate-900">{formatDate(profile.decided_at ?? profile.registered_at)}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Personal details"
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
                Edit email
              </Button>
              {profile.status !== 'REJECTED' && (
                <Button size="sm" icon={<FilePenLine className="size-4" />} onClick={() => setRequesting(true)} disabled={!!pending}>
                  Change my details
                </Button>
              )}
            </div>
          }
        />
        <CardBody>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Row label={profile.relation_type === 'HUSBAND' ? 'Wife of' : 'Son/daughter of'} value={profile.relative_name} />
            <Row label="Mobile" value={maskMobile(profile.mobile)} />
            <Row label="Date of birth" value={profile.date_of_birth ? formatDate(profile.date_of_birth) : '—'} />
            <Row label="Email" value={profile.email || '—'} />
            <Row
              className="sm:col-span-2"
              label="Address"
              value={`${profile.address_line}, ${profile.location.village_name}, Tal. ${profile.location.taluka_name}, Dist. ${profile.location.district_name} – ${profile.pincode}`}
            />
          </dl>
          <p className="mt-4 text-xs text-slate-500">
            {pending
              ? 'Your change request is waiting for review. You can send another once it is decided or withdrawn.'
              : 'Your name, mobile, address and bank account are checked by the office before they change: use "Change my details".'}
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Bank account" description="Cane payments are made to this account." />
        <CardBody>
          {bank ? (
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Row label="Account holder" value={bank.account_holder_name} />
              <Row label="Account number" value={<span className="font-mono">{bank.account_number_masked}</span>} />
              <Row label="IFSC" value={<span className="font-mono">{bank.ifsc}</span>} />
              <Row label="Bank" value={[bank.bank_name, bank.branch_name].filter(Boolean).join(', ')} />
              <Row label="Status" value={bank.is_verified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Waiting for verification</Badge>} />
            </dl>
          ) : (
            <p className="text-sm text-slate-500">No bank account on record.</p>
          )}
          <p className="mt-4 text-xs text-slate-500">
            To use a different account, choose "Change my details" and attach the new passbook or a cancelled cheque.
          </p>
        </CardBody>
      </Card>

      {!!requests.data?.length && <ChangeRequestsCard requests={requests.data} />}

      <Card>
        <CardHeader
          title="My documents"
          actions={
            <Button variant="outline" size="sm" icon={<Plus className="size-4" />} onClick={() => setUploading(true)}>
              Upload
            </Button>
          }
        />
        {profile.documents.length ? (
          <ul className="divide-y divide-slate-100">
            {profile.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <FileText className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-slate-900">{d.doc_type_label}</p>
                  <p className="text-xs text-slate-500">Uploaded {formatDateTime(d.created_at)}</p>
                  {d.status === 'REJECTED' && d.remarks && <p className="mt-1 text-xs text-red-700">{d.remarks}</p>}
                </div>
                <DocumentStatusBadge status={d.status} />
                <Button variant="ghost" size="sm" icon={<Eye className="size-4" />} onClick={() => setViewing(d)}>
                  View<span className="sr-only"> {d.doc_type_label}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<FileText className="size-6" />} title="No documents" />
        )}
      </Card>

      <Drawer open={requesting} onClose={() => setRequesting(false)} title="Change my details" width="sm:max-w-2xl">
        {requesting && <ChangeRequestForm profile={profile} onDone={() => setRequesting(false)} />}
      </Drawer>
      <Drawer open={editing} onClose={() => setEditing(false)} title="Edit email">
        {editing && <ContactForm profile={profile} onDone={() => setEditing(false)} />}
      </Drawer>
      <UploadOwnDocument open={uploading} onClose={() => setUploading(false)} />
      <DocumentViewer
        url={viewing ? ownDocumentFileUrl(viewing.id) : null}
        title={viewing?.doc_type_label ?? ''}
        fileName={viewing?.original_name}
        onClose={() => setViewing(null)}
      />
    </div>
  )
}

function Row({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-900">{value}</dd>
    </div>
  )
}

function ContactForm({ profile, onDone }: { profile: OwnFarmerProfile; onDone: () => void }) {
  const toast = useToast()
  const update = useUpdateOwnProfile()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<z.input<typeof contactUpdateSchema>, unknown, z.output<typeof contactUpdateSchema>>({
    resolver: zodResolver(contactUpdateSchema),
    defaultValues: { email: profile.email },
  })
  const { errors, isSubmitting } = form.formState
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await update.mutateAsync(values)
      toast.success('Email saved')
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, ['email']))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Email">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="own-email" label="Email" error={errors.email?.message}>
        <Input id="own-email" type="email" invalid={!!errors.email} aria-describedby={describedBy('own-email', !!errors.email)} {...form.register('email')} />
      </FormField>
      <DialogFooter inset="drawer">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}

function UploadOwnDocument({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const upload = useUploadOwnDocument()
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
    try {
      await upload.mutateAsync({ docType, file })
      toast.success('Document uploaded', 'The factory office will check it.')
      close()
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }
  return (
    <Modal
      open={open}
      onClose={close}
      title="Upload a document"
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
        <FormField id="own-doc-type" label="Document type" required>
          <Select id="own-doc-type" value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)}>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_LABELS[t]}
              </option>
            ))}
          </Select>
        </FormField>
        <DocumentPicker label={DOCUMENT_LABELS[docType]} hint={DOCUMENT_HINTS[docType]} required value={file} onChange={setFile} />
      </div>
    </Modal>
  )
}

function ChangeRequestsCard({ requests }: { requests: ChangeRequest[] }) {
  const toast = useToast()
  const cancel = useCancelChangeRequest()
  const [withdrawing, setWithdrawing] = useState<ChangeRequest | null>(null)
  return (
    <Card>
      <CardHeader title="My change requests" />
      <ul className="divide-y divide-slate-100">
        {requests.map((r) => (
          <li key={r.id} className="space-y-3 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                <span className="font-mono font-medium text-slate-900">{r.number}</span>
                <span className="text-slate-500"> · sent {formatDate(r.created_at)}</span>
              </p>
              <Badge tone={CHANGE_STATUS_TONES[r.status]}>{r.status_label}</Badge>
            </div>
            <ChangeSummary request={r} />
            <p className="text-sm text-slate-600">
              <span className="text-slate-500">Reason:</span> {r.reason}
            </p>
            {r.decision_remarks && (
              <p className={r.status === 'REJECTED' ? 'text-sm text-red-700' : 'text-sm text-slate-700'}>
                <span className="font-medium">Office:</span> {r.decision_remarks}
              </p>
            )}
            {r.status === 'PENDING' && (
              <Button variant="outline" size="sm" onClick={() => setWithdrawing(r)}>
                Withdraw request
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!withdrawing}
        title="Withdraw this request?"
        message="Your details stay as they are now. You can send a new request later."
        confirmLabel="Withdraw"
        loading={cancel.isPending}
        onCancel={() => setWithdrawing(null)}
        onConfirm={async () => {
          if (!withdrawing) return
          try {
            await cancel.mutateAsync(withdrawing.id)
            toast.success('Request withdrawn')
          } catch (error) {
            toast.error(ApiError.from(error).message)
          } finally {
            setWithdrawing(null)
          }
        }}
      />
    </Card>
  )
}
