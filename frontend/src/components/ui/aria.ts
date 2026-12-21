/** Value for aria-describedby that links a control to its FormField error or hint. */
export function describedBy(id: string, hasError: boolean, hasHint = false): string | undefined {
  if (hasError) return `${id}-error`
  if (hasHint) return `${id}-hint`
  return undefined
}
