import { z } from 'zod'

const AREA = /^\d{1,8}(\.\d{1,4})?$/

export const areaSchema = z
  .string()
  .trim()
  .min(1, 'Enter the area')
  .regex(AREA, 'Enter a number with at most 4 decimal places')
  .refine((v) => Number(v) > 0, 'The area must be more than zero')

export const landSchema = z.object({
  village: z.string().min(1, 'Choose the village'),
  survey_number: z
    .string()
    .trim()
    .min(1, 'Enter the survey or khesra number')
    .max(50, 'Use at most 50 characters')
    .transform((v) => v.replace(/\s+/g, ' ')),
  khata_number: z.string().trim().max(50, 'Use at most 50 characters'),
  area: areaSchema,
  area_unit: z.string().min(1, 'Choose the unit'),
  irrigation_type: z.string(),
  remarks: z.string().trim().max(500, 'Use at most 500 characters'),
})

export type LandValues = z.input<typeof landSchema>

export function today(): string {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export const cropSchema = z
  .object({
    season: z.string().min(1, 'Choose the season'),
    variety: z.string().min(1, 'Choose the cane variety'),
    crop_type: z.enum(['PLANT', 'RATOON']),
    planting_date: z.string().min(1, 'Enter the planting date'),
    planted_area: areaSchema,
    expected_harvest_date: z.string().min(1, 'Enter the expected harvest date'),
    already_harvested: z.boolean(),
    harvest_completed_on: z.string(),
    remarks: z.string().trim().max(500, 'Use at most 500 characters'),
  })
  .superRefine((v, ctx) => {
    if (v.planting_date && v.planting_date > today()) {
      ctx.addIssue({ code: 'custom', path: ['planting_date'], message: 'The planting date cannot be in the future' })
    }
    if (v.planting_date && v.expected_harvest_date && v.expected_harvest_date <= v.planting_date) {
      ctx.addIssue({ code: 'custom', path: ['expected_harvest_date'], message: 'The expected harvest must be after planting' })
    }
    if (v.already_harvested) {
      if (!v.harvest_completed_on) {
        ctx.addIssue({ code: 'custom', path: ['harvest_completed_on'], message: 'Enter when the harvest finished' })
      } else if (v.harvest_completed_on > today()) {
        ctx.addIssue({ code: 'custom', path: ['harvest_completed_on'], message: 'The date cannot be in the future' })
      } else if (v.planting_date && v.harvest_completed_on < v.planting_date) {
        ctx.addIssue({ code: 'custom', path: ['harvest_completed_on'], message: 'The harvest cannot finish before planting' })
      }
    }
  })

export type CropValues = z.input<typeof cropSchema>

/** Area still free on a plot in a season, in the plot's unit. Never negative. */
export function freeArea(landArea: string | number, usedAreas: (string | number)[]): number {
  const used = usedAreas.reduce<number>((sum, a) => sum + Number(a), 0)
  return Math.max(0, Math.round((Number(landArea) - used) * 10_000) / 10_000)
}
