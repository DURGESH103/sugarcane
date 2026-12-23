import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Pencil, Plus } from 'lucide-react'
import { z } from 'zod'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DialogFooter,
  Drawer,
  ErrorState,
  FormField,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  describedBy,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import { useContactAdmin, useFaqsAdmin, useSaveContact, useSaveFaq } from '../api'
import type { FAQ, PortalContact } from '../types'

const phone = z
  .string()
  .trim()
  .max(30, 'Use at most 30 characters')
  .refine((v) => v === '' || /^[+\d][\d\s-]{5,}$/.test(v), 'Enter a phone number')

const contactSchema = z.object({
  phone,
  alternate_phone: phone,
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address'),
  address: z.string().trim().max(300, 'Use at most 300 characters'),
  office_hours: z.string().trim().max(200, 'Use at most 200 characters'),
  notes: z.string().trim().max(500, 'Use at most 500 characters'),
})
type ContactValues = z.infer<typeof contactSchema>

const faqSchema = z.object({
  question: z.string().trim().min(5, 'Write the question').max(200, 'Use at most 200 characters'),
  answer: z.string().trim().min(5, 'Write the answer').max(3000, 'Use at most 3000 characters'),
  order: z.coerce.number<string | number>().int('Whole number').min(0, '0 or more').max(999, 'At most 999'),
  is_active: z.boolean(),
})

/** What farmers see on the portal's Help page: factory contact details and help questions. */
export function PortalContentPage() {
  const { hasPermission } = useAuth()
  const canEdit = hasPermission(PERMISSIONS.PORTAL_MANAGE)
  return (
    <>
      <PageHeader
        title="Farmer help content"
        description="Shown to farmers on the Help page of their portal."
        breadcrumbs={[{ label: 'Complaints', to: '/support' }, { label: 'Help content' }]}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <ContactCard canEdit={canEdit} />
        <FaqCard canEdit={canEdit} />
      </div>
    </>
  )
}

function ContactCard({ canEdit }: { canEdit: boolean }) {
  const query = useContactAdmin()
  if (query.isLoading) return <Skeleton className="h-80 w-full" />
  if (query.isError) return <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
  return query.data ? <ContactForm contact={query.data} canEdit={canEdit} /> : null
}

function ContactForm({ contact, canEdit }: { contact: PortalContact; canEdit: boolean }) {
  const toast = useToast()
  const save = useSaveContact()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<ContactValues>({ resolver: zodResolver(contactSchema), defaultValues: contact })
  const { errors, isSubmitting, isDirty } = form.formState
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync(values)
      form.reset(saved)
      toast.success('Contact details saved', 'Farmers see them now.')
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, Object.keys(contactSchema.shape)))
    }
  })
  const field = (name: keyof ContactValues, label: string, multiline = false, hint?: string) => (
    <FormField id={`pc-${name}`} label={label} error={errors[name]?.message} hint={hint}>
      {multiline ? (
        <Textarea
          id={`pc-${name}`}
          rows={3}
          disabled={!canEdit}
          invalid={!!errors[name]}
          aria-describedby={describedBy(`pc-${name}`, !!errors[name], !!hint)}
          {...form.register(name)}
        />
      ) : (
        <Input
          id={`pc-${name}`}
          disabled={!canEdit}
          invalid={!!errors[name]}
          aria-describedby={describedBy(`pc-${name}`, !!errors[name], !!hint)}
          {...form.register(name)}
        />
      )}
    </FormField>
  )
  return (
    <Card>
      <CardHeader title="Factory contact" description={contact.updated_at ? `Last changed ${formatDateTime(contact.updated_at)}` : 'Not filled in yet.'} />
      <CardBody>
        <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="Factory contact">
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            {field('phone', 'Phone')}
            {field('alternate_phone', 'Second phone')}
          </div>
          {field('email', 'Email')}
          {field('address', 'Office address', true)}
          {field('office_hours', 'Office hours', false, 'For example: Mon–Sat, 10 am to 5 pm')}
          {field('notes', 'Note for farmers', true, 'Optional, for example where to bring documents.')}
          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
                Save
              </Button>
            </div>
          )}
        </form>
      </CardBody>
    </Card>
  )
}

function FaqCard({ canEdit }: { canEdit: boolean }) {
  const query = useFaqsAdmin()
  const [editing, setEditing] = useState<FAQ | 'new' | null>(null)
  return (
    <Card className="h-fit">
      <CardHeader
        title="Help questions"
        description="About using the portal. Hidden questions stay here but farmers do not see them."
        actions={
          canEdit && (
            <Button size="sm" variant="outline" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Add
            </Button>
          )
        }
      />
      {query.isLoading ? (
        <div className="p-5">
          <Skeleton className="h-32 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {query.data?.map((f) => (
            <li key={f.id} className="flex items-start gap-3 px-5 py-3">
              <span className="w-6 shrink-0 pt-0.5 text-xs text-slate-400 tabular-nums">{f.order}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{f.question}</p>
                <p className="line-clamp-2 text-xs text-slate-500">{f.answer}</p>
              </div>
              {!f.is_active && <Badge tone="neutral">Hidden</Badge>}
              {canEdit && (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(f)}>
                  Edit<span className="sr-only"> {f.question}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add a help question' : 'Edit help question'}>
        {editing && <FaqForm faq={editing === 'new' ? null : editing} nextOrder={(query.data?.length ?? 0) * 10 + 10} onDone={() => setEditing(null)} />}
      </Drawer>
    </Card>
  )
}

function FaqForm({ faq, nextOrder, onDone }: { faq: FAQ | null; nextOrder: number; onDone: () => void }) {
  const toast = useToast()
  const save = useSaveFaq(faq?.id)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<z.input<typeof faqSchema>, unknown, z.output<typeof faqSchema>>({
    resolver: zodResolver(faqSchema),
    defaultValues: faq ?? { question: '', answer: '', order: nextOrder, is_active: true },
  })
  const { errors, isSubmitting } = form.formState
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await save.mutateAsync(values)
      toast.success('Help question saved')
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, ['question', 'answer', 'order', 'is_active']))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Help question">
      {formError && <Alert tone="danger">{formError}</Alert>}
      <FormField id="faq-question" label="Question" error={errors.question?.message} required>
        <Input id="faq-question" invalid={!!errors.question} aria-describedby={describedBy('faq-question', !!errors.question)} {...form.register('question')} />
      </FormField>
      <FormField id="faq-answer" label="Answer" error={errors.answer?.message} required>
        <Textarea
          id="faq-answer"
          rows={6}
          invalid={!!errors.answer}
          aria-describedby={describedBy('faq-answer', !!errors.answer)}
          {...form.register('answer')}
        />
      </FormField>
      <FormField id="faq-order" label="Position" hint="Lower numbers are shown first." error={errors.order?.message}>
        <Input
          id="faq-order"
          type="number"
          inputMode="numeric"
          invalid={!!errors.order}
          aria-describedby={describedBy('faq-order', !!errors.order, true)}
          {...form.register('order')}
        />
      </FormField>
      <Checkbox id="faq-active" label="Show to farmers" {...form.register('is_active')} />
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
