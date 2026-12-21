import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'
import { ApiError } from './api'

/**
 * Copies server-side field errors onto a react-hook-form instance.
 * Returns the message to show for errors that are not tied to a visible field.
 */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, fields: readonly string[]): string | null {
  const apiError = ApiError.from(error)
  let unmatched = false
  const entries = Object.entries(apiError.fields)
  for (const [name, messages] of entries) {
    if (fields.includes(name)) {
      setError(name as Path<T>, { type: 'server', message: messages[0] })
    } else {
      unmatched = true
    }
  }
  if (entries.length === 0 || unmatched) return apiError.message
  return null
}
