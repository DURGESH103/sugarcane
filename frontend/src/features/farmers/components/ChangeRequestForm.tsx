import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { Alert, Button, Checkbox, DialogFooter, FormField, Input, Textarea, describedBy, useToast } from '@/components/ui'
import { mobileSchema } from '@/features/auth/schemas'
import { applyServerErrors } from '@/lib/forms'
import { useRequestChange } from '../api'
import { addressSchema, bankSchema, personalSchema } from '../schemas'
import { changedFields } from '../changes'
import type { OwnFarmerProfile } from '../types'
import { AddressFields } from './AddressFields'
import { DocumentPicker } from './DocumentPicker'
import { BankFields, PersonalFields } from './PersonFields'

const reason = z.string().trim().min(5, 'Say why the details should change (at least 5 characters)').max(500, 'Use at most 500 characters')

const BANK_KEYS = Object.keys(bankSchema.shape) as (keyof typeof bankSchema.shape)[]

/** One schema: the bank fields are only checked (with the usual bank rules) when a bank change is asked for. */
const schema = personalSchema
  .omit({ email: true })
  .extend(addressSchema.shape)
  .extend({
    mobile: mobileSchema,
    reason,
    change_bank: z.boolean(),
    email: z.string(),
    account_holder_name: z.string(),
    account_number: z.string(),
    confirm_account_number: z.string(),
    ifsc: z.string(),
    bank_name: z.string(),
    branch_name: z.string(),
  })
  .transform((v, ctx) => {
    if (!v.change_bank) return v
    const bank = bankSchema.safeParse(Object.fromEntries(BANK_KEYS.map((k) => [k, v[k]])))
    if (!bank.success) {
      for (const issue of bank.error.issues) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path })
      return z.NEVER
    }
    if (v.confirm_account_number.replace(/[\s-]/g, '') !== bank.data.account_number) {
      ctx.addIssue({ code: 'custom', message: 'The account numbers do not match', path: ['confirm_account_number'] })
      return z.NEVER
    }
    return { ...v, ...bank.data }
  })

type Values = z.input<typeof schema>
type Output = z.output<typeof schema>

const FIELDS = [
  'full_name',
  'relation_type',
  'relative_name',
  'date_of_birth',
  'gender',
  'mobile',
  'village',
  'address_line',
  'pincode',
  'account_holder_name',
  'account_number',
  'ifsc',
  'bank_name',
  'branch_name',
  'reason',
] as const

/** The farmer asks for verified details to change; the office checks and applies them. */
export function ChangeRequestForm({ profile, onDone }: { profile: OwnFarmerProfile; onDone: () => void }) {
  const toast = useToast()
  const request = useRequestChange()
  const [document, setDocument] = useState<File | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues: {
      full_name: profile.full_name,
      relation_type: profile.relation_type,
      relative_name: profile.relative_name,
      date_of_birth: profile.date_of_birth ?? '',
      gender: profile.gender,
      email: profile.email,
      mobile: profile.mobile,
      state: String(profile.location.state),
      district: String(profile.location.district),
      taluka: String(profile.location.taluka),
      village: String(profile.location.village),
      address_line: profile.address_line,
      pincode: profile.pincode,
      change_bank: false,
      account_holder_name: '',
      account_number: '',
      confirm_account_number: '',
      ifsc: '',
      bank_name: '',
      branch_name: '',
      reason: '',
    },
  })
  const { errors, isSubmitting } = form.formState
  const changeBank = useWatch({ control: form.control, name: 'change_bank' })

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    const changes = changedFields(profile, values)
    if (Object.keys(changes).length === 0) {
      setFormError('Nothing has changed yet. Correct the details that are wrong, then send the request.')
      return
    }
    try {
      await request.mutateAsync({ input: { ...changes, reason: values.reason }, document })
      toast.success('Request sent', 'The factory office will check it. You will get an SMS with the decision.')
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, FIELDS))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6" aria-label="Change my details">
      <p className="text-sm text-slate-600">Correct what is wrong and leave the rest as it is. Nothing changes until the office approves.</p>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <fieldset className="space-y-5">
        <legend className="mb-3 text-sm font-semibold text-slate-900">Personal details</legend>
        <PersonalFields form={form} idPrefix="cr" withEmail={false} />
        <FormField id="cr-mobile" label="Mobile number" error={errors.mobile?.message} hint="A new number must be able to receive SMS." required>
          <Input
            id="cr-mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            invalid={!!errors.mobile}
            aria-describedby={describedBy('cr-mobile', !!errors.mobile, true)}
            {...form.register('mobile')}
          />
        </FormField>
      </fieldset>
      <fieldset className="space-y-5">
        <legend className="mb-3 text-sm font-semibold text-slate-900">Address</legend>
        <AddressFields form={form} idPrefix="cr-addr" />
      </fieldset>
      <fieldset className="space-y-4">
        <legend className="mb-3 text-sm font-semibold text-slate-900">Bank account</legend>
        <Checkbox id="cr-change-bank" label="My cane payments should go to a different bank account" {...form.register('change_bank')} />
        {changeBank && (
          <>
            <BankFields form={form} idPrefix="cr-bank" />
            <p className="text-xs text-slate-500">The new account is checked again before any payment is made to it.</p>
          </>
        )}
      </fieldset>
      <FormField id="cr-reason" label="Why should these details change?" error={errors.reason?.message} required>
        <Textarea
          id="cr-reason"
          rows={3}
          maxLength={500}
          invalid={!!errors.reason}
          aria-describedby={describedBy('cr-reason', !!errors.reason)}
          {...form.register('reason')}
        />
      </FormField>
      <DocumentPicker
        label="Supporting document"
        hint={
          changeBank ? 'A photo of the new passbook or a cancelled cheque.' : 'Optional: for example an Aadhaar card for a name or date-of-birth correction.'
        }
        value={document}
        onChange={setDocument}
        disabled={isSubmitting}
      />
      <DialogFooter inset="drawer">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          Send request
        </Button>
      </DialogFooter>
    </form>
  )
}
