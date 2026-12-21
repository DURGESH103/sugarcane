import { useState } from 'react'
import { Link } from 'react-router'
import { Alert, Card, CardBody } from '@/components/ui'
import { maskMobile } from '@/lib/format'
import { ApplicationSummaryCard } from '../components/ApplicationSummaryCard'
import { MobileVerification } from '../components/MobileVerification'
import { RegistrationLayout } from '../components/RegistrationLayout'
import type { ApplicationSummary } from '../types'

export function RegistrationStatusPage() {
  const [result, setResult] = useState<{ mobile: string; application: ApplicationSummary | null } | null>(null)
  return (
    <RegistrationLayout
      title="Check your application"
      subtitle={result ? `Mobile ${maskMobile(result.mobile)}` : 'Verify the mobile number you registered with.'}
    >
      {!result ? (
        <Card>
          <CardBody>
            <MobileVerification onVerified={(mobile, verified) => setResult({ mobile, application: verified.application })} />
          </CardBody>
        </Card>
      ) : result.application ? (
        <ApplicationSummaryCard application={result.application} />
      ) : (
        <Alert tone="info" title="No application found">
          There is no registration for this number.{' '}
          <Link to="/register" className="font-medium underline">
            Register now
          </Link>
        </Alert>
      )}
      <p className="mt-6 text-center text-sm text-slate-500">
        <Link to="/farmer/login" className="font-medium text-brand-700 hover:underline">
          Back to sign in
        </Link>
      </p>
    </RegistrationLayout>
  )
}
