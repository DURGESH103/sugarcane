import { cn } from '@/lib/cn'
import { initials } from '@/lib/format'

export function Avatar({ name, size = 'md', className }: { name: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const sizes = { sm: 'size-8 text-xs', md: 'size-9 text-sm', lg: 'size-14 text-lg' }
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-accent-100 font-semibold text-accent-800', sizes[size], className)}
    >
      {initials(name) || '?'}
    </span>
  )
}
