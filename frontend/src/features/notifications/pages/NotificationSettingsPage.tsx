import { useState } from 'react'
import { Mail, MessageSquareText, ScrollText } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Alert, Badge, Button, Card, CardHeader, Checkbox, ErrorState, PageHeader, Skeleton, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { useChannelStatus, useEventSettings, useSaveEventSetting, type EventSetting } from '../settingsApi'

/**
 * Which events send an SMS or an email. Farmers and staff always get the in-app notice; SMS goes
 * to farmers only. Messages are sent in the background and listed in the message log.
 */
export function NotificationSettingsPage() {
  const navigate = useNavigate()
  const events = useEventSettings()
  const channels = useChannelStatus()
  const c = channels.data
  return (
    <>
      <PageHeader
        title="Notification settings"
        description="In-app notices are always sent. Choose which events also send an SMS (farmers) or an email (anyone with an address)."
        actions={
          <Button variant="outline" icon={<ScrollText className="size-4" />} onClick={() => navigate('/admin/settings/notifications/log')}>
            Message log
          </Button>
        }
      />
      {c && (
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MessageSquareText className="size-4 text-slate-500" aria-hidden="true" /> SMS
            </p>
            {c.sms_live ? (
              c.sms_ready ? (
                <p className="mt-1 text-sm text-slate-600">Sent through MSG91. Each event needs its DLT template id on the server.</p>
              ) : (
                <Alert tone="danger" className="mt-2">
                  MSG91 is selected but its key is missing on the server. SMS messages will fail.
                </Alert>
              )
            ) : (
              <Alert tone="warning" className="mt-2">
                No SMS provider is connected ({c.sms_backend}). Messages are written to the server log only. Set MSG91 in the server settings to send real SMS.
              </Alert>
            )}
          </Card>
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Mail className="size-4 text-slate-500" aria-hidden="true" /> Email
            </p>
            {c.email_live ? (
              <p className="mt-1 text-sm text-slate-600">Sent through the mail server configured on the server.</p>
            ) : (
              <Alert tone="warning" className="mt-2">
                No mail server is connected ({c.email_backend}). Emails are not delivered until SMTP is set in the server settings.
              </Alert>
            )}
            {(c.queued > 0 || c.failed > 0) && (
              <p className="mt-2 text-sm text-slate-600">
                {c.queued > 0 && <Badge tone="info">{c.queued} waiting</Badge>} {c.failed > 0 && <Badge tone="danger">{c.failed} failed</Badge>}
              </p>
            )}
          </Card>
        </div>
      )}
      <Card>
        <CardHeader title="Events" />
        {events.isLoading && (
          <div className="space-y-2 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}
        {events.isError && <ErrorState message={ApiError.from(events.error).message} onRetry={() => events.refetch()} />}
        {events.data && (
          <ul className="divide-y divide-slate-100">
            {events.data.map((e) => (
              <EventRow key={e.event} setting={e} smsLive={!!c?.sms_live} />
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function EventRow({ setting, smsLive }: { setting: EventSetting; smsLive: boolean }) {
  const toast = useToast()
  const save = useSaveEventSetting()
  // The boxes follow the click at once; when the saved setting changes (saved, or put back after
  // an error) they follow that instead.
  const [shown, setShown] = useState({ sms: setting.sms_enabled, email: setting.email_enabled, from: setting })
  if (shown.from !== setting) setShown({ sms: setting.sms_enabled, email: setting.email_enabled, from: setting })
  const change = (body: { sms_enabled?: boolean; email_enabled?: boolean }) => {
    setShown((s) => ({ ...s, sms: body.sms_enabled ?? s.sms, email: body.email_enabled ?? s.email }))
    save.change({ event: setting.event, ...body }, (error) => toast.error('Not saved', ApiError.from(error).message))
  }
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-900">
          {setting.label} {setting.is_default && <span className="text-xs font-normal text-slate-400">(default)</span>}
        </p>
        <p className="text-sm text-slate-500">{setting.description}</p>
        {smsLive && shown.sms && !setting.sms_template_configured && (
          <p className="mt-1 text-xs text-amber-700">No MSG91 template id is set for this event, so its SMS will fail.</p>
        )}
      </div>
      <div className="flex gap-6">
        <Checkbox
          id={`sms-${setting.event}`}
          label="SMS"
          aria-label={`SMS: ${setting.label}`}
          checked={shown.sms}
          onChange={(e) => change({ sms_enabled: e.target.checked })}
        />
        <Checkbox
          id={`email-${setting.event}`}
          label="Email"
          aria-label={`Email: ${setting.label}`}
          checked={shown.email}
          onChange={(e) => change({ email_enabled: e.target.checked })}
        />
      </div>
    </li>
  )
}
