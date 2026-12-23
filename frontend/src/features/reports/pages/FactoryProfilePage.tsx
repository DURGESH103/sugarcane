import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { ImageUp, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, FormField, Input, PageHeader, Skeleton, Textarea, describedBy, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { applyServerErrors } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import { fetchLogo, useFactoryProfile, useSaveFactoryProfile } from '../api'
import type { FactoryProfile } from '../types'

const factorySchema = z.object({
  name: z.string().trim().max(150, 'Use at most 150 characters'),
  address: z.string().trim().max(300, 'Use at most 300 characters'),
  phone: z
    .string()
    .trim()
    .max(40, 'Use at most 40 characters')
    .refine((v) => v === '' || /^[\d\s+\-(),]+$/.test(v), 'Use digits, spaces and + - ( ) only'),
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), 'Enter the 15-character GSTIN, for example 27AAAAA0000A1Z5'),
})
type Values = z.infer<typeof factorySchema>
const LOGO_MAX = 5 * 1024 * 1024

/** The factory's details printed at the top of every report, export and print-out. */
export function FactoryProfilePage() {
  const query = useFactoryProfile()
  return (
    <>
      <PageHeader
        title="Factory details"
        description="Printed at the top of every report, export and print-out. Only what you enter here is shown."
        breadcrumbs={[{ label: 'Reports', to: '/reports' }, { label: 'Factory details' }]}
      />
      {query.isLoading && <Skeleton className="h-96 w-full max-w-3xl" />}
      {query.isError && <ErrorState message={ApiError.from(query.error).message} onRetry={() => query.refetch()} />}
      {query.data && <FactoryForm profile={query.data} />}
    </>
  )
}

function FactoryForm({ profile }: { profile: FactoryProfile }) {
  const toast = useToast()
  const { hasPermission } = useAuth()
  const canEdit = hasPermission(PERMISSIONS.SETTINGS_MANAGE)
  const save = useSaveFactoryProfile()
  const [formError, setFormError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null)
  const [logoError, setLogoError] = useState<string | null>(null)
  const [serverLogo, setServerLogo] = useState<string | null>(null)
  const logoFile = preview?.file ?? null
  const logoUrl = preview?.url ?? (profile.has_logo ? serverLogo : null)

  const choose = (file: File | null) => setPreview(file ? { file, url: URL.createObjectURL(file) } : null)
  // Each preview URL is released when it is replaced or the page closes.
  useEffect(() => {
    if (!preview) return
    return () => URL.revokeObjectURL(preview.url)
  }, [preview])
  const form = useForm<z.input<typeof factorySchema>, unknown, Values>({
    resolver: zodResolver(factorySchema),
    defaultValues: { name: profile.name, address: profile.address, phone: profile.phone, email: profile.email, gstin: profile.gstin },
  })
  const { errors, isSubmitting, isDirty } = form.formState

  // The saved logo is only served to signed-in staff, so it is fetched with the session.
  useEffect(() => {
    if (!profile.has_logo) return
    let url: string | null = null
    let live = true
    void fetchLogo().then((u) => {
      url = u
      if (live) setServerLogo(u)
    })
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [profile.has_logo, profile.updated_at])

  const submit = async (values: Values, extra: { logo?: File | null; remove_logo?: boolean } = {}) => {
    setFormError(null)
    try {
      const saved = await save.mutateAsync({ ...values, ...extra })
      form.reset({ name: saved.name, address: saved.address, phone: saved.phone, email: saved.email, gstin: saved.gstin })
      choose(null)
      toast.success('Factory details saved', 'Reports use them from now on.')
    } catch (error) {
      const message = applyServerErrors(error, form.setError, Object.keys(factorySchema.shape))
      const logo = ApiError.from(error).fields.logo?.[0]
      if (logo) setLogoError(logo)
      setFormError(logo ? null : message)
    }
  }
  const onSubmit = form.handleSubmit((values) => submit(values, { logo: logoFile }))

  const field = (name: keyof Values, label: string, hint?: string, multiline = false) => (
    <FormField id={`fp-${name}`} label={label} error={errors[name]?.message} hint={hint}>
      {multiline ? (
        <Textarea
          id={`fp-${name}`}
          rows={2}
          disabled={!canEdit}
          invalid={!!errors[name]}
          aria-describedby={describedBy(`fp-${name}`, !!errors[name], !!hint)}
          {...form.register(name)}
        />
      ) : (
        <Input
          id={`fp-${name}`}
          disabled={!canEdit}
          invalid={!!errors[name]}
          aria-describedby={describedBy(`fp-${name}`, !!errors[name], !!hint)}
          {...form.register(name)}
        />
      )}
    </FormField>
  )

  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="Details for report headers"
        description={
          profile.updated_at ? `Last changed ${formatDateTime(profile.updated_at)} by ${profile.updated_by_name ?? 'an administrator'}` : 'Not filled in yet.'
        }
      />
      <CardBody>
        <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="Factory details">
          {formError && <Alert tone="danger">{formError}</Alert>}
          {!canEdit && <Alert tone="info">Only administrators can change these details.</Alert>}
          {field('name', 'Factory name', 'Leave empty to use the name set on the server.')}
          {field('address', 'Address', undefined, true)}
          <div className="grid gap-4 sm:grid-cols-2">
            {field('phone', 'Phone')}
            {field('email', 'Email')}
          </div>
          {field('gstin', 'GSTIN', 'Optional. Printed as entered after checking its format.')}

          <FormField id="fp-logo" label="Logo" error={logoError ?? undefined} hint="Optional. JPEG or PNG, up to 5 MB. Printed on PDF reports.">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex size-20 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                {logoUrl ? (
                  <img src={logoUrl} alt="Factory logo" className="size-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400">No logo</span>
                )}
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 focus-within:ring-2 focus-within:ring-brand-500 hover:bg-slate-50">
                    <ImageUp className="size-4" aria-hidden="true" />
                    {profile.has_logo || logoFile ? 'Choose another' : 'Choose image'}
                    <input
                      id="fp-logo"
                      type="file"
                      accept="image/jpeg,image/png"
                      className="sr-only"
                      aria-describedby={describedBy('fp-logo', !!logoError, true)}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null
                        e.target.value = ''
                        setLogoError(null)
                        if (file && !['image/jpeg', 'image/png'].includes(file.type)) return setLogoError('Choose a JPEG or PNG image.')
                        if (file && file.size > LOGO_MAX) return setLogoError('The image is larger than 5 MB.')
                        choose(file)
                      }}
                    />
                  </label>
                  {profile.has_logo && !logoFile && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      icon={<Trash2 className="size-4" />}
                      loading={save.isPending}
                      onClick={() => void submit(factorySchema.parse(form.getValues()), { remove_logo: true })}
                    >
                      Remove logo
                    </Button>
                  )}
                </div>
              )}
            </div>
          </FormField>

          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" loading={isSubmitting} disabled={!isDirty && !logoFile}>
                Save
              </Button>
            </div>
          )}
        </form>
      </CardBody>
    </Card>
  )
}
