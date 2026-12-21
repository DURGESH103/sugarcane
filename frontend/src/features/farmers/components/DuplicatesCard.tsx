import { useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, Button, Card, CardBody, CardHeader, FormField, Skeleton, Textarea, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { PERMISSIONS } from '@/features/auth/types'
import { ApiError } from '@/lib/api'
import { formatDate, formatDateTime, maskMobile } from '@/lib/format'
import { useClearDuplicates, useFarmerDuplicates } from '../api'
import type { FarmerDetail } from '../types'
import { FarmerStatusBadge } from './FarmerStatusBadge'

/** Possible duplicates (same name and the same village, date of birth or relative). */
export function DuplicatesCard({ farmer }: { farmer: FarmerDetail }) {
  const { hasPermission } = useAuth()
  const toast = useToast()
  const show = farmer.has_possible_duplicates || farmer.possible_duplicate_ids.length > 0
  const query = useFarmerDuplicates(farmer.id, show)
  const clear = useClearDuplicates(farmer.id)
  const [remark, setRemark] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!show) return null
  const report = query.data
  const canClear = hasPermission(PERMISSIONS.FARMERS_VERIFY) && (farmer.status === 'PENDING' || farmer.status === 'VERIFIED')

  const submit = async () => {
    if (remark.trim().length < 5) {
      setError('Explain why these are different people (at least 5 characters).')
      return
    }
    setError(null)
    try {
      await clear.mutateAsync(remark.trim())
      toast.success('Duplicate check recorded')
      setRemark('')
    } catch (err) {
      setError(ApiError.from(err).message)
    }
  }

  return (
    <Card className={report?.needs_review ? 'border-red-200' : undefined}>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {report?.needs_review ? (
              <AlertTriangle className="size-4.5 text-red-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4.5 text-emerald-600" aria-hidden="true" />
            )}
            Possible duplicates
          </span>
        }
        description="Farmers with the same name and the same village, date of birth or father's/husband's name."
      />
      {query.isLoading ? (
        <CardBody>
          <Skeleton className="h-12 w-full" />
        </CardBody>
      ) : query.isError ? (
        <CardBody>
          <Alert tone="danger">{ApiError.from(query.error).message}</Alert>
        </CardBody>
      ) : report ? (
        <>
          {report.matches.length ? (
            <ul className="divide-y divide-slate-100">
              {report.matches.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <Link to={`/farmers/${m.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                      {m.full_name}
                    </Link>
                    <span className="ml-2 font-mono text-xs text-slate-500">{m.farmer_code ?? m.application_ref}</span>
                    <p className="text-xs text-slate-500">
                      Relative: {m.relative_name} · {m.village_name}, {m.taluka_name} · {maskMobile(m.mobile)}
                      {m.date_of_birth && ` · born ${formatDate(m.date_of_birth)}`}
                    </p>
                  </div>
                  <FarmerStatusBadge status={m.status} />
                  {report.reviewed_ids.includes(m.id) && <span className="text-xs text-emerald-700">Checked</span>}
                </li>
              ))}
            </ul>
          ) : (
            <CardBody className="text-sm text-slate-500">The earlier matches no longer apply.</CardBody>
          )}
          <CardBody className="space-y-3 border-t border-slate-100">
            {report.remark && !report.needs_review && (
              <p className="text-sm text-slate-600">
                <span className="font-medium text-slate-800">
                  Checked{farmer.duplicates_cleared_at ? ` on ${formatDateTime(farmer.duplicates_cleared_at)}` : ''}:
                </span>{' '}
                {report.remark}
              </p>
            )}
            {report.needs_review && canClear && (
              <>
                {error && <Alert tone="danger">{error}</Alert>}
                <FormField
                  id="dup-remark"
                  label="These are different people because…"
                  hint="For example: different father's name on the ID proof, different village."
                >
                  <Textarea id="dup-remark" rows={2} maxLength={500} value={remark} onChange={(e) => setRemark(e.target.value)} />
                </FormField>
                <div className="flex justify-end">
                  <Button variant="secondary" loading={clear.isPending} onClick={submit}>
                    Not duplicates
                  </Button>
                </div>
                <p className="text-xs text-slate-500">If this is the same person, reject this registration instead.</p>
              </>
            )}
            {report.needs_review && !canClear && <p className="text-sm text-slate-500">A registration officer must check these before verification.</p>}
          </CardBody>
        </>
      ) : null}
    </Card>
  )
}
