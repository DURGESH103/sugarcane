import type { FieldErrors, FieldValues, Path, UseFormReturn } from 'react-hook-form'
import { FormField, Input, Select, describedBy } from '@/components/ui'
import type { BankValues, PersonalValues } from '../schemas'

type Size = 'md' | 'lg'

function useNames<T extends FieldValues, V>(form: UseFormReturn<T>) {
  return {
    p: (name: keyof V) => name as unknown as Path<T>,
    errors: form.formState.errors as FieldErrors<V & FieldValues>,
  }
}

/** Name, relative, date of birth, gender and email. */
export function PersonalFields<T extends FieldValues & PersonalValues>({
  form,
  idPrefix = 'farmer',
  size = 'md',
  withEmail = true,
}: {
  form: UseFormReturn<T>
  idPrefix?: string
  size?: Size
  /** Leave the email out where it is edited separately (the farmer's change request). */
  withEmail?: boolean
}) {
  const { register } = form
  const { p, errors } = useNames<T, PersonalValues>(form)
  const id = (name: string) => `${idPrefix}-${name}`
  const selectClass = size === 'lg' ? 'h-12 text-base' : undefined
  const maxDob = new Date(new Date().setFullYear(new Date().getFullYear() - 18)).toISOString().slice(0, 10)
  return (
    <div className="space-y-5">
      <FormField id={id('full_name')} label="Full name" error={errors.full_name?.message} hint="As written on the bank passbook." required>
        <Input
          id={id('full_name')}
          autoComplete="name"
          inputSize={size}
          invalid={!!errors.full_name}
          aria-describedby={describedBy(id('full_name'), !!errors.full_name, true)}
          {...register(p('full_name'))}
        />
      </FormField>
      <div className="grid gap-5 sm:grid-cols-[10rem_1fr]">
        <FormField id={id('relation_type')} label="Relation" error={errors.relation_type?.message} required>
          <Select id={id('relation_type')} className={selectClass} {...register(p('relation_type'))}>
            <option value="FATHER">Son/daughter of</option>
            <option value="HUSBAND">Wife of</option>
          </Select>
        </FormField>
        <FormField id={id('relative_name')} label="Father's or husband's name" error={errors.relative_name?.message} required>
          <Input
            id={id('relative_name')}
            autoComplete="off"
            inputSize={size}
            invalid={!!errors.relative_name}
            aria-describedby={describedBy(id('relative_name'), !!errors.relative_name)}
            {...register(p('relative_name'))}
          />
        </FormField>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id={id('date_of_birth')} label="Date of birth" error={errors.date_of_birth?.message}>
          <Input
            id={id('date_of_birth')}
            type="date"
            max={maxDob}
            autoComplete="bday"
            inputSize={size}
            invalid={!!errors.date_of_birth}
            aria-describedby={describedBy(id('date_of_birth'), !!errors.date_of_birth)}
            {...register(p('date_of_birth'))}
          />
        </FormField>
        <FormField id={id('gender')} label="Gender" error={errors.gender?.message}>
          <Select id={id('gender')} className={selectClass} {...register(p('gender'))}>
            <option value="">Prefer not to say</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </Select>
        </FormField>
      </div>
      {withEmail && (
        <FormField id={id('email')} label="Email" error={errors.email?.message}>
          <Input
            id={id('email')}
            type="email"
            autoComplete="email"
            inputSize={size}
            invalid={!!errors.email}
            aria-describedby={describedBy(id('email'), !!errors.email)}
            {...register(p('email'))}
          />
        </FormField>
      )}
    </div>
  )
}

/** Bank account for cane payments; the account number is typed twice. */
export function BankFields<T extends FieldValues & BankValues>({
  form,
  idPrefix = 'bank',
  size = 'md',
}: {
  form: UseFormReturn<T>
  idPrefix?: string
  size?: Size
}) {
  const { register } = form
  const { p, errors } = useNames<T, BankValues>(form)
  const id = (name: string) => `${idPrefix}-${name}`
  return (
    <div className="space-y-5">
      <FormField id={id('account_holder_name')} label="Account holder name" error={errors.account_holder_name?.message} required>
        <Input
          id={id('account_holder_name')}
          autoComplete="off"
          inputSize={size}
          invalid={!!errors.account_holder_name}
          aria-describedby={describedBy(id('account_holder_name'), !!errors.account_holder_name)}
          {...register(p('account_holder_name'))}
        />
      </FormField>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id={id('account_number')} label="Account number" error={errors.account_number?.message} required>
          <Input
            id={id('account_number')}
            inputMode="numeric"
            autoComplete="off"
            inputSize={size}
            className="font-mono"
            invalid={!!errors.account_number}
            aria-describedby={describedBy(id('account_number'), !!errors.account_number)}
            {...register(p('account_number'))}
          />
        </FormField>
        <FormField id={id('confirm_account_number')} label="Re-enter account number" error={errors.confirm_account_number?.message} required>
          <Input
            id={id('confirm_account_number')}
            inputMode="numeric"
            autoComplete="off"
            inputSize={size}
            className="font-mono"
            onPaste={(e) => e.preventDefault()}
            invalid={!!errors.confirm_account_number}
            aria-describedby={describedBy(id('confirm_account_number'), !!errors.confirm_account_number)}
            {...register(p('confirm_account_number'))}
          />
        </FormField>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id={id('ifsc')} label="IFSC code" error={errors.ifsc?.message} hint="11 characters, printed on the passbook or cheque." required>
          <Input
            id={id('ifsc')}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={11}
            inputSize={size}
            className="font-mono uppercase"
            invalid={!!errors.ifsc}
            aria-describedby={describedBy(id('ifsc'), !!errors.ifsc, true)}
            {...register(p('ifsc'))}
          />
        </FormField>
        <FormField id={id('bank_name')} label="Bank name" error={errors.bank_name?.message} required>
          <Input
            id={id('bank_name')}
            autoComplete="off"
            inputSize={size}
            invalid={!!errors.bank_name}
            aria-describedby={describedBy(id('bank_name'), !!errors.bank_name)}
            {...register(p('bank_name'))}
          />
        </FormField>
      </div>
      <FormField id={id('branch_name')} label="Branch" error={errors.branch_name?.message}>
        <Input id={id('branch_name')} autoComplete="off" inputSize={size} {...register(p('branch_name'))} />
      </FormField>
    </div>
  )
}
