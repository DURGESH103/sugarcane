import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { ArrowLeft, ArrowRight, Check, Pencil } from 'lucide-react'
import { Link } from 'react-router'
import { z } from 'zod'
import { Alert, Button, Card, CardBody, Checkbox } from '@/components/ui'
import { AddressFields } from '@/features/farmers/components/AddressFields'
import { DocumentPicker } from '@/features/farmers/components/DocumentPicker'
import { BankFields, PersonalFields } from '@/features/farmers/components/PersonFields'
import { DOCUMENT_HINTS, DOCUMENT_LABELS, DOCUMENT_TYPES, REQUIRED_DOCUMENTS } from '@/features/farmers/constants'
import { ADDRESS_FIELDS, BANK_FIELDS, PERSONAL_FIELDS, toBankInput, toFarmerInput } from '@/features/farmers/payload'
import { addressSchema, bankSchema, personalSchema } from '@/features/farmers/schemas'
import type { DocumentType } from '@/features/farmers/types'
import { useDistricts, useStates, useTalukas, useVillages } from '@/features/locations/api'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/cn'
import { maskMobile } from '@/lib/format'
import { TOKEN_ERRORS, registrationApi } from '../api'
import { ApplicationSummaryCard } from '../components/ApplicationSummaryCard'
import { MobileVerification } from '../components/MobileVerification'
import { RegistrationLayout } from '../components/RegistrationLayout'
import { clearDraft, clearToken, loadDraft, loadToken, saveDraft, saveToken, type StoredToken } from '../session'
import type { ApplicationSummary, RegistrationVerified } from '../types'

const wizardSchema = personalSchema
  .extend(addressSchema.shape)
  .extend(bankSchema.shape)
  .refine((v) => v.confirm_account_number.replace(/[\s-]/g, '') === v.account_number, {
    message: 'The account numbers do not match',
    path: ['confirm_account_number'],
  })
type WizardInput = z.input<typeof wizardSchema>
type WizardOutput = z.output<typeof wizardSchema>

const STEPS = [
  { key: 'personal', title: 'Your details', fields: PERSONAL_FIELDS },
  { key: 'address', title: 'Address', fields: ADDRESS_FIELDS },
  { key: 'bank', title: 'Bank account', fields: BANK_FIELDS },
  { key: 'documents', title: 'Documents', fields: [] },
  { key: 'review', title: 'Check and submit', fields: [] },
] as const

const EMPTY: WizardInput = {
  full_name: '',
  relation_type: 'FATHER',
  relative_name: '',
  date_of_birth: '',
  gender: '',
  email: '',
  address_line: '',
  state: '',
  district: '',
  taluka: '',
  village: '',
  pincode: '',
  account_holder_name: '',
  account_number: '',
  confirm_account_number: '',
  ifsc: '',
  bank_name: '',
  branch_name: '',
}

type Files = Partial<Record<DocumentType, File>>

export function RegisterPage() {
  const [session, setSession] = useState<StoredToken | null>(() => loadToken())
  const [existing, setExisting] = useState<ApplicationSummary | null>(null)
  const [submitted, setSubmitted] = useState<ApplicationSummary | null>(null)
  const [expiredNotice, setExpiredNotice] = useState(false)

  const onVerified = (mobile: string, result: RegistrationVerified) => {
    const stored = { mobile, token: result.registration_token, expiresAt: Date.now() + result.expires_in * 1000 }
    saveToken(stored)
    setSession(stored)
    setExpiredNotice(false)
    // A live application (anything but a rejection) means there is nothing to fill in.
    setExisting(result.application && result.application.status !== 'REJECTED' ? result.application : null)
  }

  if (submitted) {
    return (
      <RegistrationLayout title="Application submitted" subtitle="Keep your application number. You will get an SMS when it is reviewed.">
        <ApplicationSummaryCard application={submitted} />
      </RegistrationLayout>
    )
  }

  if (!session) {
    return (
      <RegistrationLayout
        title="Register as a cane grower"
        subtitle="It takes about 10 minutes. Keep your ID proof and bank passbook ready."
        aside={
          <ol className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500" aria-label="What you will need">
            <li>1. Mobile number</li>
            <li>2. Personal details and address</li>
            <li>3. Bank account</li>
            <li>4. Photos of your documents</li>
          </ol>
        }
      >
        <Card>
          <CardBody>
            {expiredNotice && (
              <Alert tone="warning" className="mb-4">
                Your verification expired. Verify your number again to continue: the details you entered are kept.
              </Alert>
            )}
            <MobileVerification onVerified={onVerified} />
          </CardBody>
        </Card>
        <p className="mt-6 text-center text-sm text-slate-500">
          Already applied?{' '}
          <Link to="/register/status" className="font-medium text-brand-700 hover:underline">
            Check your application
          </Link>
          {' · '}
          <Link to="/farmer/login" className="font-medium text-brand-700 hover:underline">
            Sign in
          </Link>
        </p>
      </RegistrationLayout>
    )
  }

  if (existing) {
    return (
      <RegistrationLayout title="You have already applied" subtitle={`Mobile ${maskMobile(session.mobile)}`}>
        <ApplicationSummaryCard application={existing} />
      </RegistrationLayout>
    )
  }

  return (
    <Wizard
      session={session}
      onExpired={() => {
        clearToken()
        setSession(null)
        setExpiredNotice(true)
      }}
      onSubmitted={(summary) => {
        clearToken()
        clearDraft()
        setSubmitted(summary)
      }}
      onAlreadyRegistered={async () => {
        try {
          setExisting(await registrationApi.status(session.token))
        } catch {
          setExisting(null)
        }
      }}
    />
  )
}

function Wizard({
  session,
  onExpired,
  onSubmitted,
  onAlreadyRegistered,
}: {
  session: StoredToken
  onExpired: () => void
  onSubmitted: (summary: ApplicationSummary) => void
  onAlreadyRegistered: () => void
}) {
  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<Files>({})
  const [fileErrors, setFileErrors] = useState<Partial<Record<DocumentType, string>>>({})
  const [consent, setConsent] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const form = useForm<WizardInput, unknown, WizardOutput>({
    resolver: zodResolver(wizardSchema),
    defaultValues: { ...EMPTY, ...loadDraft(session.mobile) },
    // Validate when "Continue" is pressed, not on blur: a message vanishing on blur moves the
    // button under the finger and the tap misses it on phones.
    mode: 'onSubmit',
  })
  const values = useWatch({ control: form.control })

  // Once a field shows an error, re-check it as the farmer types so the message clears straight away.
  const { subscribe, getFieldState, trigger } = form
  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ name }) => {
          const field = name as keyof WizardInput | undefined
          if (field && getFieldState(field).error) void trigger(field)
        },
      }),
    [subscribe, getFieldState, trigger],
  )

  // Save the non-sensitive details as the farmer types (bank numbers are never stored).
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(session.mobile, values), 400)
    return () => window.clearTimeout(timer)
  }, [values, session.mobile])

  const goTo = (next: number) => {
    setStep(next)
    setFormError(null)
    window.scrollTo({ top: 0 })
    window.setTimeout(() => heading.current?.focus(), 0)
  }

  const next = async () => {
    const fields = STEPS[step]!.fields
    if (fields.length && !(await form.trigger([...fields], { shouldFocus: true }))) return
    if (STEPS[step]!.key === 'documents') {
      const missing = Object.fromEntries(REQUIRED_DOCUMENTS.filter((t) => !files[t]).map((t) => [t, `Add your ${DOCUMENT_LABELS[t].toLowerCase()}.`]))
      setFileErrors(missing)
      if (Object.keys(missing).length) return
    }
    goTo(step + 1)
  }

  const submit = () =>
    form.handleSubmit(
      async (data) => {
        if (!consent) {
          setFormError('Confirm that the details are correct.')
          return
        }
        setFormError(null)
        setSubmitting(true)
        const body = new FormData()
        for (const [key, value] of Object.entries({ ...toFarmerInput(data), ...toBankInput(data) })) {
          if (value !== null && value !== '') body.append(key, String(value))
        }
        for (const [type, file] of Object.entries(files)) if (file) body.append(`doc_${type}`, file, file.name)
        try {
          onSubmitted(await registrationApi.submit(session.token, body))
        } catch (error) {
          const apiError = ApiError.from(error)
          if (TOKEN_ERRORS.includes(apiError.code)) return onExpired()
          if (apiError.code === 'already_registered') return onAlreadyRegistered()
          // Put each server message on its field and open the first step that has one.
          let firstStep = STEPS.length - 1
          for (const [field, messages] of Object.entries(apiError.fields)) {
            if (field.startsWith('doc_')) {
              setFileErrors((prev) => ({ ...prev, [field.slice(4)]: messages[0] }))
              firstStep = Math.min(firstStep, 3)
              continue
            }
            const index = STEPS.findIndex((s) => (s.fields as readonly string[]).includes(field))
            if (index >= 0) {
              form.setError(field as keyof WizardInput, { type: 'server', message: messages[0] })
              firstStep = Math.min(firstStep, index)
            }
          }
          setFormError(apiError.message)
          if (firstStep !== step) goTo(firstStep)
        } finally {
          setSubmitting(false)
        }
      },
      (errors) => {
        const index = STEPS.findIndex((s) => s.fields.some((f) => f in errors))
        if (index >= 0) goTo(index)
      },
    )()

  const current = STEPS[step]!
  return (
    <RegistrationLayout title="Register as a cane grower" subtitle={`Mobile ${maskMobile(session.mobile)} verified`} aside={<StepProgress step={step} />}>
      <form
        noValidate
        aria-label={current.title}
        onSubmit={(e) => {
          e.preventDefault()
          if (current.key === 'review') void submit()
          else void next()
        }}
      >
        <Card>
          <CardBody className="space-y-5">
            <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold text-slate-900 focus:outline-none">
              {current.title}
            </h2>
            {formError && <Alert tone="danger">{formError}</Alert>}
            {current.key === 'personal' && <PersonalFields form={form} idPrefix="reg" size="lg" />}
            {current.key === 'address' && <AddressFields form={form} idPrefix="reg" size="lg" />}
            {current.key === 'bank' && (
              <>
                <p className="text-sm text-slate-600">Cane payments are made to this account. It should be in your own name.</p>
                <BankFields form={form} idPrefix="reg" size="lg" />
              </>
            )}
            {current.key === 'documents' && (
              <>
                <p className="text-sm text-slate-600">
                  Take a clear photo in good light, or choose a JPG, PNG or PDF file (up to 5 MB). Do not upload your Aadhaar card.
                </p>
                <div className="space-y-3">
                  {DOCUMENT_TYPES.map((type) => (
                    <DocumentPicker
                      key={type}
                      label={DOCUMENT_LABELS[type]}
                      hint={DOCUMENT_HINTS[type]}
                      required={REQUIRED_DOCUMENTS.includes(type)}
                      value={files[type] ?? null}
                      error={fileErrors[type]}
                      onChange={(file) => {
                        setFiles((prev) => ({ ...prev, [type]: file ?? undefined }))
                        setFileErrors((prev) => ({ ...prev, [type]: undefined }))
                      }}
                      disabled={submitting}
                    />
                  ))}
                </div>
              </>
            )}
            {current.key === 'review' && <Review values={values as WizardInput} files={files} onEdit={goTo} consent={consent} setConsent={setConsent} />}
          </CardBody>
        </Card>
        <div className="mt-5 flex gap-3">
          {step > 0 && (
            <Button variant="outline" size="lg" icon={<ArrowLeft className="size-4" />} onClick={() => goTo(step - 1)} disabled={submitting}>
              Back
            </Button>
          )}
          <Button type="submit" size="lg" className="flex-1" loading={submitting} icon={current.key === 'review' ? <Check className="size-4" /> : undefined}>
            {current.key === 'review' ? 'Submit application' : 'Continue'}
            {current.key !== 'review' && <ArrowRight className="size-4" aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </RegistrationLayout>
  )
}

function StepProgress({ step }: { step: number }) {
  return (
    <nav aria-label="Registration steps" className="mt-5">
      <p className="mb-2 text-xs font-medium text-slate-500">
        Step {step + 1} of {STEPS.length}: {STEPS[step]!.title}
      </p>
      <ol className="grid grid-cols-5 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s.key} aria-current={i === step ? 'step' : undefined} className={cn('h-1.5 rounded-full', i <= step ? 'bg-brand-600' : 'bg-slate-200')}>
            <span className="sr-only">
              {s.title}
              {i < step ? ' (done)' : ''}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  )
}

function Review({
  values,
  files,
  onEdit,
  consent,
  setConsent,
}: {
  values: WizardInput
  files: Files
  onEdit: (step: number) => void
  consent: boolean
  setConsent: (v: boolean) => void
}) {
  const states = useStates()
  const districts = useDistricts(values.state ? Number(values.state) : null)
  const talukas = useTalukas(values.district ? Number(values.district) : null)
  const villages = useVillages(values.taluka ? Number(values.taluka) : null)
  const name = (list: { id: number; name: string }[] | undefined, id: string) => list?.find((x) => String(x.id) === id)?.name ?? '…'
  const account = values.account_number.replace(/[\s-]/g, '')
  const sections = [
    {
      step: 0,
      title: 'Your details',
      rows: [
        ['Name', values.full_name],
        [values.relation_type === 'HUSBAND' ? 'Wife of' : 'Son/daughter of', values.relative_name],
        ['Date of birth', values.date_of_birth || 'Not given'],
        ['Email', values.email || 'Not given'],
      ],
    },
    {
      step: 1,
      title: 'Address',
      rows: [
        ['Address', values.address_line],
        ['Village', `${name(villages.data, values.village)}, Tal. ${name(talukas.data, values.taluka)}`],
        ['District', `${name(districts.data, values.district)}, ${name(states.data, values.state)}`],
        ['PIN code', values.pincode],
      ],
    },
    {
      step: 2,
      title: 'Bank account',
      rows: [
        ['Account holder', values.account_holder_name],
        ['Account number', account.length > 4 ? `${'•'.repeat(account.length - 4)}${account.slice(-4)}` : account],
        ['IFSC', values.ifsc.toUpperCase()],
        ['Bank', [values.bank_name, values.branch_name].filter(Boolean).join(', ')],
      ],
    },
    {
      step: 3,
      title: 'Documents',
      rows: DOCUMENT_TYPES.filter((t) => files[t]).map((t) => [DOCUMENT_LABELS[t], files[t]!.name]),
    },
  ]
  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section key={section.title} className="rounded-lg border border-slate-200" aria-label={section.title}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <h3 className="text-sm font-semibold text-slate-900">{section.title}</h3>
            <Button variant="ghost" size="sm" icon={<Pencil className="size-3.5" />} onClick={() => onEdit(section.step)}>
              Edit<span className="sr-only"> {section.title}</span>
            </Button>
          </div>
          <dl className="divide-y divide-slate-100 text-sm">
            {section.rows.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[8rem_1fr] gap-3 px-4 py-2">
                <dt className="text-slate-500">{label}</dt>
                <dd className="min-w-0 break-words text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <Checkbox
        id="reg-consent"
        checked={consent}
        onChange={(e) => setConsent(e.target.checked)}
        label="The details and documents are correct and belong to me."
        description="The factory uses them to register you as a grower and to pay for your cane."
      />
    </div>
  )
}
