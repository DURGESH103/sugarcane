import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { BadgeCheck, Eye, EyeOff, Landmark, Pencil } from 'lucide-react'
import type { z } from 'zod'
import { Alert, Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, DialogFooter, Drawer, EmptyState, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import { revealAccountNumber, useUpdateBankAccount, useVerifyBankAccount } from '../api'
import { BANK_FIELDS, toBankInput } from '../payload'
import { confirmedBankSchema, type BankValues } from '../schemas'
import type { FarmerDetail } from '../types'
import { BankFields } from './PersonFields'

const REVEAL_SECONDS = 30

export function BankAccountCard({ farmer }: { farmer: FarmerDetail }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const bank = farmer.bank_account
  const verify = useVerifyBankAccount(farmer.id)
  const [revealed, setRevealed] = useState<string | null>(null)
  const [revealing, setRevealing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirmVerify, setConfirmVerify] = useState(false)
  const open = farmer.status !== 'REJECTED'
  const can = {
    reveal: hasPermission(PERMISSIONS.FARMERS_VIEW_BANK),
    verify: hasPermission(PERMISSIONS.FARMERS_VERIFY) && open,
    edit: hasPermission(PERMISSIONS.FARMERS_UPDATE) && open,
  }

  // The full number is shown briefly, then hidden again.
  useEffect(() => {
    if (!revealed) return
    const timer = window.setTimeout(() => setRevealed(null), REVEAL_SECONDS * 1000)
    return () => window.clearTimeout(timer)
  }, [revealed])

  const reveal = async () => {
    if (revealed) {
      setRevealed(null)
      return
    }
    setRevealing(true)
    try {
      setRevealed((await revealAccountNumber(farmer.id)).account_number)
    } catch (error) {
      toast.error('Could not show the account number', ApiError.from(error).message)
    } finally {
      setRevealing(false)
    }
  }

  const markVerified = async () => {
    try {
      await verify.mutateAsync()
      toast.success('Bank details verified')
    } catch (error) {
      toast.error('Could not verify the bank details', ApiError.from(error).message)
    } finally {
      setConfirmVerify(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Bank account"
        description="Cane payments are made to this account."
        actions={
          can.edit && (
            <Button variant="outline" size="sm" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
              {bank ? 'Change' : 'Add'}
            </Button>
          )
        }
      />
      {bank ? (
        <CardBody className="space-y-4">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Account holder</dt>
              <dd className="font-medium text-slate-900">{bank.account_holder_name}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Account number</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono font-medium text-slate-900" aria-live="polite">
                  {revealed ?? bank.account_number_masked}
                </span>
                {can.reveal && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    loading={revealing}
                    icon={revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    onClick={reveal}
                  >
                    {revealed ? 'Hide' : 'Show'}
                  </Button>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">IFSC</dt>
              <dd className="font-mono text-slate-900">{bank.ifsc}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Bank and branch</dt>
              <dd className="text-slate-900">
                {bank.bank_name}
                {bank.branch_name && `, ${bank.branch_name}`}
              </dd>
            </div>
          </dl>
          {revealed && (
            <p className="text-xs text-slate-500">Viewing the full number is recorded in the audit trail. It hides after {REVEAL_SECONDS} seconds.</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5">
            {bank.is_verified ? (
              <p className="flex items-center gap-2 text-sm text-emerald-800">
                <BadgeCheck className="size-4.5" aria-hidden="true" />
                Verified by {bank.verified_by_name ?? 'staff'} on {formatDateTime(bank.verified_at)}
              </p>
            ) : (
              <>
                <Badge tone="warning">Not verified</Badge>
                {can.verify && (
                  <Button size="sm" variant="secondary" icon={<BadgeCheck className="size-4" />} onClick={() => setConfirmVerify(true)}>
                    Mark verified
                  </Button>
                )}
              </>
            )}
          </div>
        </CardBody>
      ) : (
        <EmptyState icon={<Landmark className="size-6" />} title="No bank details" description="Bank details are required before approval." />
      )}

      <ConfirmDialog
        open={confirmVerify}
        title="Mark bank details verified?"
        tone="primary"
        message="Confirm that the account holder name, account number and IFSC match the passbook or cancelled cheque."
        confirmLabel="Mark verified"
        loading={verify.isPending}
        onConfirm={markVerified}
        onCancel={() => setConfirmVerify(false)}
      />
      <Drawer
        open={editing}
        onClose={() => setEditing(false)}
        title={bank ? 'Change bank details' : 'Add bank details'}
        description="New details must be verified again."
      >
        {editing && <BankForm farmer={farmer} onDone={() => setEditing(false)} />}
      </Drawer>
    </Card>
  )
}

function BankForm({ farmer, onDone }: { farmer: FarmerDetail; onDone: () => void }) {
  const toast = useToast()
  const update = useUpdateBankAccount(farmer.id)
  const [formError, setFormError] = useState<string | null>(null)
  const bank = farmer.bank_account
  const form = useForm<BankValues, unknown, z.output<typeof confirmedBankSchema>>({
    resolver: zodResolver(confirmedBankSchema),
    defaultValues: {
      account_holder_name: bank?.account_holder_name ?? farmer.full_name,
      account_number: '',
      confirm_account_number: '',
      ifsc: bank?.ifsc ?? '',
      bank_name: bank?.bank_name ?? '',
      branch_name: bank?.branch_name ?? '',
    },
  })
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await update.mutateAsync(toBankInput(values))
      toast.success('Bank details saved', 'They must be verified again before approval or payment.')
      onDone()
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, BANK_FIELDS))
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label="Bank details">
      {formError && <Alert tone="danger">{formError}</Alert>}
      {farmer.status === 'VERIFIED' && <Alert tone="info">This registration is verified. Changing the bank details sends it back for review.</Alert>}
      <BankFields form={form} />
      <DialogFooter inset="drawer">
        <Button variant="outline" onClick={onDone} disabled={form.formState.isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={form.formState.isSubmitting}>
          Save bank details
        </Button>
      </DialogFooter>
    </form>
  )
}
