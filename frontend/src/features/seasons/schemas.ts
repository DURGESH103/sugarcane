import { z } from 'zod'
import type { BadgeTone } from '@/components/ui'
import type { SeasonStatus } from './types'

export const SEASON_TONES: Record<SeasonStatus, BadgeTone> = { PLANNED: 'info', ACTIVE: 'success', CLOSED: 'neutral' }

export const seasonSchema = z
  .object({
    name: z.string().trim().min(4, 'Enter the season name, for example 2026-27').max(30, 'Use at most 30 characters'),
    code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9]{2,8}$/, 'Use 2 to 8 letters or digits, for example 2627')),
    start_date: z.string().min(1, 'Choose the start date'),
    end_date: z.string().min(1, 'Choose the end date'),
    remarks: z.string().trim().max(500, 'Use at most 500 characters'),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, { path: ['end_date'], message: 'The end date must be on or after the start date' })

export type SeasonValues = z.input<typeof seasonSchema>

/** "2026-27" → "2627" as a starting suggestion for the code. */
export function suggestSeasonCode(name: string): string {
  const match = name.match(/(\d{2})(\d{2})\s*[-/]\s*(\d{2})(\d{2})?/)
  if (match) return `${match[2]}${match[4] ?? match[3]}`
  return name
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 8)
    .toUpperCase()
}
