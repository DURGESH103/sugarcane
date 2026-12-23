import { LayoutGrid } from 'lucide-react'
import { greeting } from '@/lib/format'
import { Card, CardBody, CardHeader, PageHeader } from '@/components/ui'
import { useCurrentUser } from '@/features/auth/AuthProvider'
import { ManagementOverview } from '@/features/reports/components/ManagementOverview'
import { AccountSecurityCard, RecentNotificationsCard, SecurityTip } from '../components/widgets'

const roleFocus: Record<string, string> = {
  REGISTRATION_OFFICER: 'Farmer registration, land records and crop registration.',
  WEIGHBRIDGE_OPERATOR: 'Vehicle arrivals, gross and tare weighments, and weighment slips.',
  ACCOUNTS_MANAGER: 'Cane rates, deductions, payment approvals and reconciliation.',
  ACCOUNTANT: 'Advances, payment preparation and farmer ledgers.',
}

export function StaffDashboard() {
  const user = useCurrentUser()
  return (
    <>
      <PageHeader title={`${greeting()}, ${user.full_name.split(' ')[0]}`} description={`${user.role.name} · Staff workspace`} />
      <ManagementOverview />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Your work area" />
            <CardBody className="flex items-start gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-700" aria-hidden="true">
                <LayoutGrid className="size-5" />
              </span>
              <div className="text-sm">
                <p className="font-medium text-slate-900">{roleFocus[user.role.code] ?? 'Your assigned modules.'}</p>
                <p className="mt-1 text-slate-500">
                  Your menu shows only the modules your role can use. New modules appear there automatically when the administrator enables them.
                </p>
              </div>
            </CardBody>
          </Card>
          <RecentNotificationsCard />
        </div>
        <div className="space-y-6">
          <AccountSecurityCard />
          <SecurityTip />
        </div>
      </div>
    </>
  )
}
