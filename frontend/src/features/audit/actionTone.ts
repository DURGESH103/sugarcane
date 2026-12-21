import type { BadgeTone } from '@/components/ui'

export function actionTone(action: string): BadgeTone {
  if (/FAILED|LOCKED|REUSE|DEACTIVATED/.test(action)) return 'danger'
  if (/PASSWORD|PERMISSIONS/.test(action)) return 'warning'
  if (/CREATED|ACTIVATED/.test(action)) return 'success'
  if (action.startsWith('AUTH_')) return 'info'
  return 'neutral'
}
