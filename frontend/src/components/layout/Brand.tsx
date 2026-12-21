import { cn } from '@/lib/cn'

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('size-9 shrink-0', className)} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#17593b" />
      <g fill="none" stroke="#e9f6ee" strokeWidth="4" strokeLinecap="round">
        <path d="M24 52V14" />
        <path d="M24 24h4M24 34h4M24 44h4" />
        <path d="M40 52V20" />
        <path d="M40 30h4M40 40h4" />
      </g>
      <path d="M24 14c6-6 14-6 16-2-6 1-11 2-16 2z" fill="#74cdc2" />
      <path d="M40 20c5-5 11-4 12 0-5 1-8 1-12 0z" fill="#74cdc2" />
    </svg>
  )
}

export function BrandName({ tone = 'dark', subtitle }: { tone?: 'dark' | 'light'; subtitle?: string }) {
  return (
    <span className="min-w-0 leading-tight">
      <span className={cn('block truncate text-[15px] font-semibold tracking-tight', tone === 'light' ? 'text-white' : 'text-slate-900')}>
        SugarCane Connect
      </span>
      {subtitle && <span className={cn('block truncate text-xs', tone === 'light' ? 'text-white/60' : 'text-slate-500')}>{subtitle}</span>}
    </span>
  )
}
