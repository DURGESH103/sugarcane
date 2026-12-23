import type { ParserSettings } from './types'

const UNIT_TO_KG: Record<string, number> = { KG: 1, QUINTAL: 100, TONNE: 1000 }
const kg = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

/**
 * Tries a frame pattern on a sample frame the same way the agent will, so a technician can check
 * the configuration before activating the weighbridge. Patterns are written in Python syntax
 * ((?P<weight>…)); the named groups are converted for the browser's regex engine.
 */
export function previewFrame(settings: Partial<ParserSettings>, frame: string): { ok: boolean; message: string } {
  const pattern = settings.pattern?.trim()
  if (!pattern) return { ok: false, message: 'Enter the frame pattern first.' }
  let regex: RegExp
  try {
    regex = new RegExp(pattern.replace(/\(\?P</g, '(?<'))
  } catch {
    return { ok: false, message: 'The pattern is not a valid regular expression.' }
  }
  const match = regex.exec(frame.trim())
  if (!match?.groups?.weight) return { ok: false, message: 'The frame does not match the pattern (or has no weight group).' }
  const raw = Number(match.groups.weight.replace(/\s/g, ''))
  if (Number.isNaN(raw)) return { ok: false, message: `“${match.groups.weight}” is not a number.` }
  const weight = (raw / (settings.divisor || 1)) * (UNIT_TO_KG[settings.unit ?? 'KG'] ?? 1)
  const stable =
    match.groups.stable !== undefined && settings.stable_value ? (match.groups.stable === settings.stable_value ? ' · stable' : ' · not stable') : ''
  return { ok: true, message: `Reads as ${kg.format(weight)} kg${stable}` }
}
