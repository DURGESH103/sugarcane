import type { BadgeTone } from '@/components/ui'
import type { RoleCode } from '@/features/auth/types'

export const ROLE_OPTIONS: { code: RoleCode; name: string }[] = [
  { code: 'SUPER_ADMIN', name: 'Super Admin' },
  { code: 'FACTORY_MANAGER', name: 'Factory Manager' },
  { code: 'REGISTRATION_OFFICER', name: 'Registration Officer' },
  { code: 'WEIGHBRIDGE_OPERATOR', name: 'Weighbridge Operator' },
  { code: 'ACCOUNTS_MANAGER', name: 'Accounts Manager' },
  { code: 'ACCOUNTANT', name: 'Accountant' },
  { code: 'FARMER', name: 'Farmer' },
]

export function roleTone(code: RoleCode): BadgeTone {
  if (code === 'SUPER_ADMIN') return 'navy'
  if (code === 'FACTORY_MANAGER') return 'brand'
  if (code === 'FARMER') return 'accent'
  return 'neutral'
}

/** A strong temporary password: 12 chars, letters + digits + a symbol, no look-alike characters. */
export function generateTempPassword(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz'
  const digits = '23456789'
  const symbols = '#@$%&*'
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0]! % set.length]!
  const chars = [pick(letters), pick(letters.toLowerCase()), pick(digits), pick(symbols), ...Array.from({ length: 8 }, () => pick(letters + digits))]
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1)
    ;[chars[i], chars[j]] = [chars[j]!, chars[i]!]
  }
  return chars.join('')
}
