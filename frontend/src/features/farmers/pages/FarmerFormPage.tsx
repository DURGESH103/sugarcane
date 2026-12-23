import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router'
import type { z } from 'zod'
import { Alert, Button, Card, CardBody, CardHeader, Checkbox, ErrorState, FormField, Input, PageHeader, Skeleton, describedBy, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { applyServerErrors } from '@/lib/forms'
import { ApiError } from '@/lib/api'
import { useCreateFarmer, useFarmer, useUpdateFarmer } from '../api'
import { AddressFields } from '../components/AddressFields'
import { BankFields, PersonalFields } from '../components/PersonFields'
import { ADDRESS_FIELDS, BANK_FIELDS, PERSONAL_FIELDS, fromFarmer, toBankInput, toFarmerInput } from '../payload'
import { staffFarmerEditSchema, staffFarmerSchema, type StaffFarmerEditValues, type StaffFarmerValues } from '../schemas'
import type { FarmerDetail } from '../types'

const CREATE_FIELDS = [...PERSONAL_FIELDS, ...ADDRESS_FIELDS, ...BANK_FIELDS, 'mobile', 'approve_now'] as const
const EDIT_FIELDS = [...PERSONAL_FIELDS, ...ADDRESS_FIELDS, 'mobile'] as const

function MobileField({ error, register, hint }: { error?: string; register: object; hint?: string }) {
  return (
    <FormField id="farmer-mobile" label="Mobile number" error={error} hint={hint} required>
      <Input
        id="farmer-mobile"
        type="tel"
        inputMode="numeric"
        autoComplete="off"
        placeholder="10 digits"
        invalid={!!error}
        aria-describedby={describedBy('farmer-mobile', !!error, !!hint)}
        {...register}
      />
    </FormField>
  )
}

export function NewFarmerPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const canApprove = hasPermission(PERMISSIONS.FARMERS_APPROVE)
  const canAddPlaces = hasPermission(PERMISSIONS.LOCATIONS_MANAGE)
  const create = useCreateFarmer()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<StaffFarmerValues, unknown, z.output<typeof staffFarmerSchema>>({
    resolver: zodResolver(staffFarmerSchema),
    defaultValues: {
      full_name: '',
      relation_type: 'FATHER',
      relative_name: '',
      date_of_birth: '',
      gender: '',
      email: '',
      mobile: '',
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
      approve_now: false,
    },
  })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      const farmer = await create.mutateAsync({ ...toFarmerInput(values), ...toBankInput(values), mobile: values.mobile, approve_now: values.approve_now })
      toast.success(
        farmer.status === 'APPROVED' ? 'Farmer approved' : 'Farmer added',
        farmer.status === 'APPROVED'
          ? `${farmer.full_name} is registered as ${farmer.farmer_code}.`
          : `Application ${farmer.application_ref} is waiting for review.`,
      )
      navigate(`/farmers/${farmer.id}`, { replace: true })
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, CREATE_FIELDS))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  })

  return (
    <>
      <PageHeader
        title="Add farmer"
        description="Enter the details from the farmer's documents. Upload the documents on the next screen."
        breadcrumbs={[{ label: 'Farmers', to: '/farmers' }, { label: 'Farmer list', to: '/farmers/list' }, { label: 'Add farmer' }]}
      />
      <form onSubmit={onSubmit} noValidate aria-label="Add farmer" className="mx-auto max-w-3xl space-y-6">
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Card>
          <CardHeader title="Personal details" />
          <CardBody className="space-y-5">
            <PersonalFields form={form} />
            <MobileField error={errors.mobile?.message} register={form.register('mobile')} hint="The farmer signs in to the portal with this number." />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Address" />
          <CardBody>
            <AddressFields form={form} canAddPlaces={canAddPlaces} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Bank account" description="Cane payments are made to this account." />
          <CardBody>
            <BankFields form={form} />
          </CardBody>
        </Card>
        {canApprove && (
          <Card>
            <CardBody>
              <Checkbox
                id="approve_now"
                label="Approve now"
                description="Use only when you have checked the original documents and bank details in person. The farmer gets a Farmer ID and portal access straight away."
                {...form.register('approve_now')}
              />
            </CardBody>
          </Card>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => navigate(-1)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            Save farmer
          </Button>
        </div>
      </form>
    </>
  )
}

export function EditFarmerPage() {
  const id = Number(useParams().id)
  const query = useFarmer(id)
  return (
    <>
      <PageHeader
        title="Edit farmer"
        description={query.data ? `${query.data.full_name} · ${query.data.farmer_code ?? query.data.application_ref}` : undefined}
        breadcrumbs={[
          { label: 'Farmers', to: '/farmers' },
          { label: 'Farmer list', to: '/farmers/list' },
          { label: query.data?.full_name ?? 'Farmer', to: `/farmers/${id}` },
          { label: 'Edit' },
        ]}
      />
      {query.isLoading ? (
        <Card className="mx-auto max-w-3xl space-y-4 p-6">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </Card>
      ) : query.isError ? (
        <Card className="mx-auto max-w-3xl">
          <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />
        </Card>
      ) : query.data ? (
        <EditFarmerForm farmer={query.data} />
      ) : null}
    </>
  )
}

function EditFarmerForm({ farmer }: { farmer: FarmerDetail }) {
  const { hasPermission } = useAuth()
  const canAddPlaces = hasPermission(PERMISSIONS.LOCATIONS_MANAGE)
  const navigate = useNavigate()
  const toast = useToast()
  const update = useUpdateFarmer(farmer.id)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<StaffFarmerEditValues, unknown, z.output<typeof staffFarmerEditSchema>>({
    resolver: zodResolver(staffFarmerEditSchema),
    defaultValues: fromFarmer(farmer),
  })
  const { errors, isSubmitting, isDirty } = form.formState

  if (farmer.status === 'REJECTED') {
    return (
      <Alert tone="warning" title="Rejected registrations cannot be edited" className="mx-auto max-w-3xl">
        <Link to={`/farmers/${farmer.id}`} className="font-medium underline">
          Back to the farmer
        </Link>
      </Alert>
    )
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      const saved = await update.mutateAsync({ ...toFarmerInput(values), mobile: values.mobile })
      toast.success(
        'Changes saved',
        farmer.status === 'VERIFIED' && saved.status === 'PENDING' ? 'The registration went back to review because its details changed.' : undefined,
      )
      navigate(`/farmers/${farmer.id}`)
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, EDIT_FIELDS))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Edit farmer" className="mx-auto max-w-3xl space-y-6">
      {formError && <Alert tone="danger">{formError}</Alert>}
      {farmer.status === 'VERIFIED' && <Alert tone="info">This registration is verified. Saving changes sends it back for review.</Alert>}
      {farmer.has_portal_account && (
        <Alert tone="info">Changing the mobile number moves the farmer&apos;s sign-in to the new number and signs them out on every device.</Alert>
      )}
      <Card>
        <CardHeader title="Personal details" />
        <CardBody className="space-y-5">
          <PersonalFields form={form} />
          <MobileField error={errors.mobile?.message} register={form.register('mobile')} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Address" />
        <CardBody>
          <AddressFields form={form} canAddPlaces={canAddPlaces} />
        </CardBody>
      </Card>
      <p className="text-sm text-slate-500">Bank details and documents are changed from the farmer&apos;s page.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={() => navigate(`/farmers/${farmer.id}`)} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          Save changes
        </Button>
      </div>
    </form>
  )
}
