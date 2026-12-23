import { cn } from '@/lib/cn'
import { initials } from '@/lib/format'

const sizes = { sm: 'size-8 text-xs', md: 'size-9 text-sm', lg: 'size-14 text-lg', xl: 'size-24 text-2xl' }

export function Avatar({
  name,
  src,
  size = 'md',
  className,
}: {
  name: string
  /** A photo to show instead of the initials. */
  src?: string | null
  size?: keyof typeof sizes
  className?: string
}) {
  if (src) {
    return <img src={src} alt="" aria-hidden="true" className={cn('shrink-0 rounded-full bg-slate-100 object-cover', sizes[size], className)} />
  }
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-accent-100 font-semibold text-accent-800', sizes[size], className)}
    >
      {initials(name) || '?'}
    </span>
  )
}
