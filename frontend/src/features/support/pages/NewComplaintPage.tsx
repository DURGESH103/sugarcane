import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { z } from 'zod'
import { Alert, Button, Card, CardBody, FormField, Input, Select, Textarea, describedBy, useToast } from '@/components/ui'
import { useOwnDeliveries } from '@/features/procurement/api'
import { applyServerErrors } from '@/lib/forms'
import { formatDate } from '@/lib/format'
import { useRaiseComplaint } from '../api'
import { AttachmentsPicker } from '../components/AttachmentsPicker'
import { COMPLAINT_CATEGORIES } from '../constants'
import type { ComplaintCategory } from '../types'

const schema = z.object({
  category: z.enum(['PAYMENT', 'WEIGHMENT', 'DELIVERY', 'PROFILE', 'LAND', 'OTHER'], { message: 'Choose what the complaint is about' }),
  subject: z.string().trim().min(5, 'Write at least 5 characters').max(150, 'Use at most 150 characters'),
  description: z.string().trim().min(10, 'Describe the problem in at least 10 characters').max(3000, 'Use at most 3000 characters'),
  delivery: z.string(),
})
type Values = z.infer<typeof schema>

const CATEGORY_VALUES = COMPLAINT_CATEGORIES.map((c) => c.value)
const DELIVERY_CATEGORIES: ComplaintCategory[] = ['WEIGHMENT', 'DELIVERY', 'PAYMENT']

export function NewComplaintPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const raise = useRaiseComplaint()
  const deliveries = useOwnDeliveries({ page: 1 })
  const [files, setFiles] = useState<File[]>([])
  const [formError, setFormError] = useState<string | null>(null)
  const preset = params.get('category') as ComplaintCategory | null
  const payment = Number(params.get('payment')) || null
  const paymentNumber = params.get('ref') ?? ''

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      category: preset && CATEGORY_VALUES.includes(preset) ? preset : (undefined as unknown as ComplaintCategory),
      subject: '',
      description: '',
      delivery: params.get('delivery') ?? '',
    },
  })
  const { errors, isSubmitting } = form.formState
  const category = useWatch({ control: form.control, name: 'category' })

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      const created = await raise.mutateAsync({
        category: values.category,
        subject: values.subject,
        description: values.description,
        delivery: DELIVERY_CATEGORIES.includes(values.category) && values.delivery ? Number(values.delivery) : null,
        payment,
        files,
      })
      toast.success('Complaint sent', `Number ${created.number}. You will be told when the office replies.`)
      navigate(`/farmer/help/complaints/${created.id}`, { replace: true })
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, ['category', 'subject', 'description', 'delivery']))
    }
  })

  return (
    <div className="space-y-4">
      <Link to="/farmer/help" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Help
      </Link>
      <h1 className="text-xl font-semibold text-slate-900">Raise a complaint</h1>
      <Card>
        <CardBody>
          <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="New complaint">
            {formError && <Alert tone="danger">{formError}</Alert>}
            <FormField id="cmp-category" label="What is it about?" error={errors.category?.message} required>
              <Select
                id="cmp-category"
                invalid={!!errors.category}
                aria-describedby={describedBy('cmp-category', !!errors.category)}
                {...form.register('category')}
              >
                <option value="">Choose…</option>
                {COMPLAINT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </FormField>
            {DELIVERY_CATEGORIES.includes(category) && (deliveries.data?.items.length ?? 0) > 0 && (
              <FormField
                id="cmp-delivery"
                label="Which delivery?"
                hint="Optional. Choose it if the problem is about one load."
                error={errors.delivery?.message}
              >
                <Select id="cmp-delivery" aria-describedby={describedBy('cmp-delivery', !!errors.delivery, true)} {...form.register('delivery')}>
                  <option value="">Not about one delivery</option>
                  {deliveries.data?.items.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.delivery_number} · {formatDate(d.delivery_date)}
                    </option>
                  ))}
                </Select>
              </FormField>
            )}
            {payment && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                About payment <span className="font-mono font-medium">{paymentNumber || `#${payment}`}</span>
              </p>
            )}
            <FormField id="cmp-subject" label="Short title" error={errors.subject?.message} required>
              <Input
                id="cmp-subject"
                maxLength={150}
                placeholder="For example: Net weight on my slip looks low"
                invalid={!!errors.subject}
                aria-describedby={describedBy('cmp-subject', !!errors.subject)}
                {...form.register('subject')}
              />
            </FormField>
            <FormField id="cmp-description" label="What happened?" error={errors.description?.message} required>
              <Textarea
                id="cmp-description"
                rows={5}
                maxLength={3000}
                invalid={!!errors.description}
                aria-describedby={describedBy('cmp-description', !!errors.description)}
                {...form.register('description')}
              />
            </FormField>
            <AttachmentsPicker value={files} onChange={setFiles} disabled={isSubmitting} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => navigate('/farmer/help')} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" size="lg" loading={isSubmitting}>
                Send complaint
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}
