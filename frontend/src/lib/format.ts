const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })
const relative = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' })

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  return dateTime.format(new Date(value))
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  return dateOnly.format(new Date(value))
}

export function formatRelative(value?: string | null, now: Date = new Date()): string {
  if (!value) return '—'
  const seconds = Math.round((new Date(value).getTime() - now.getTime()) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 45) return 'just now'
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (abs < 86400 * 7) return relative.format(Math.round(seconds / 86400), 'day')
  return formatDate(value)
}

export function greeting(now = new Date()): string {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')
}

export function maskMobile(mobile?: string | null): string {
  if (!mobile) return '—'
  return `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`
}

/** "1 farmer", "3 farmers" (Indian digit grouping). */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${new Intl.NumberFormat('en-IN').format(count)} ${count === 1 ? singular : pluralForm}`
}
