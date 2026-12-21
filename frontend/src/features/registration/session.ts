import type { PersonalValues, AddressValues } from '@/features/farmers/schemas'

/**
 * Keeps the wizard's progress if the page is reloaded or the phone drops the tab.
 * The verification token lives in sessionStorage (this tab only, gone when it closes).
 * The draft keeps personal and address details only; bank numbers and documents are never stored.
 */
const TOKEN_KEY = 'sc-registration-token'
const DRAFT_KEY = 'sc-registration-draft'
const DRAFT_TTL_MS = 7 * 24 * 3600 * 1000

export interface StoredToken {
  mobile: string
  token: string
  expiresAt: number
}

export function saveToken(value: StoredToken) {
  try {
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value))
  } catch {
    // storage unavailable (private mode): the user verifies again after a reload
  }
}

export function loadToken(now = Date.now()): StoredToken | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as StoredToken
    // Leave a minute of margin so a submission does not start with an about-to-expire token.
    return value.expiresAt - 60_000 > now ? value : null
  } catch {
    return null
  }
}

export function clearToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore
  }
}

export type DraftValues = Partial<PersonalValues & AddressValues>

const DRAFT_FIELDS: (keyof DraftValues)[] = [
  'full_name',
  'relation_type',
  'relative_name',
  'date_of_birth',
  'gender',
  'email',
  'address_line',
  'state',
  'district',
  'taluka',
  'village',
  'pincode',
]

export function saveDraft(mobile: string, values: Record<string, unknown>, now = Date.now()) {
  const draft: Record<string, unknown> = {}
  for (const key of DRAFT_FIELDS) if (typeof values[key] === 'string') draft[key] = values[key]
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ mobile, savedAt: now, values: draft }))
  } catch {
    // ignore
  }
}

export function loadDraft(mobile: string, now = Date.now()): DraftValues | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw) as { mobile: string; savedAt: number; values: DraftValues }
    if (draft.mobile !== mobile || now - draft.savedAt > DRAFT_TTL_MS) return null
    return draft.values
  } catch {
    return null
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY)
  } catch {
    // ignore
  }
}
