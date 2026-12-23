import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { APPROVED_FARMER, createAcceptedDelivery, isoDate, signOut, staffLogin, uniqueVehicle } from './support'

// Runs after the finance workflow (alphabetical, one worker), but creates the delivery it checks.
test('manager dashboard, factory details, a filtered report with export and print, and notification settings', async ({ page, request }) => {
  test.slow()
  await createAcceptedDelivery(request, uniqueVehicle('BR07R'), 18000, 7500) // 105 qtl net, received today

  await staffLogin(page, 'admin', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)

  // Dashboard figures come from the records
  const figures = page.getByRole('region', { name: 'Key figures' })
  await expect(figures.getByText('Cane received today')).toBeVisible()
  await expect(figures.getByText('Active farmers')).toBeVisible()
  await expect(page.getByRole('img', { name: /Cane received per day for the last 30 days/ })).toBeVisible()
  await page.getByRole('button', { name: 'Show as a table' }).first().click()
  await expect(page.getByRole('table', { name: 'Cane received per day' })).toBeVisible()

  // Factory details for report headers
  await page.goto('/admin/settings/factory')
  const factory = page.getByRole('form', { name: 'Factory details' })
  await factory.getByLabel('Factory name').fill('E2E Sahakari Sakhar Karkhana')
  await factory.getByLabel('GSTIN').fill('27abcde1234f1z5')
  await factory.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Factory details saved')).toBeVisible()
  await expect(factory.getByLabel('GSTIN')).toHaveValue('27ABCDE1234F1Z5')

  // Report centre → farmer-wise supply, filtered to today
  await page.getByRole('navigation').getByRole('link', { name: 'Report centre' }).click()
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: /Farmer-wise cane supply/ }).click()
  await page.getByLabel('From').fill(isoDate(0))
  await page.getByLabel('To', { exact: true }).fill(isoDate(0))
  await expect(page).toHaveURL(/date_from=.*date_to=/)
  const table = page.getByRole('table', { name: 'Farmer-wise cane supply' })
  await expect(table.getByRole('cell', { name: APPROVED_FARMER })).toBeVisible()
  await expect(table.getByText('Total (all pages)')).toBeVisible()
  await expect(page.getByText('Accepted weight, on the day the weighment was confirmed.')).toBeVisible()

  // CSV export carries the factory header and the same rows
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'CSV (.csv)' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^farmer-supply-\d{4}-\d{2}-\d{2}\.csv$/)
  const csv = readFileSync((await file.path())!, 'utf-8')
  expect(csv).toContain('E2E Sahakari Sakhar Karkhana')
  expect(csv).toContain('GSTIN 27ABCDE1234F1Z5')
  expect(csv).toContain(APPROVED_FARMER)

  // Print view
  await page.evaluate('window.print = () => undefined')
  await page.getByRole('button', { name: 'Print' }).click()
  await expect(page).toHaveURL(/\/reports\/farmer-supply\/print\?/)
  await expect(page.getByText('E2E Sahakari Sakhar Karkhana')).toBeVisible()
  await expect(page.getByText(/Filters: From: .*To:/)).toBeVisible()
  await expect(page.getByRole('table', { name: 'Farmer-wise cane supply' }).getByRole('cell', { name: APPROVED_FARMER })).toBeVisible()

  // Notification settings: switch an event's SMS on, and the message log lists sent SMS
  await page.goto('/admin/settings/notifications')
  const recorded = () => page.getByRole('checkbox', { name: 'SMS: Cane delivery recorded' })
  const before = await recorded().isChecked() // off by default; a repeated run may find it on
  await recorded().setChecked(!before)
  await page.reload()
  await expect(recorded()).toBeChecked({ checked: !before }) // saved on the server
  await recorded().setChecked(before)
  await page.reload()
  await expect(recorded()).toBeChecked({ checked: before })
  await page.getByRole('button', { name: 'Message log' }).click()
  await page.getByLabel('Channel').selectOption('SMS')
  await expect(page.getByRole('table', { name: 'SMS and email log' }).getByText('Cane delivery weighed').first()).toBeVisible()
  await signOut(page)
})

test('a registration officer sees farmer reports but not payment reports or settings', async ({ page }) => {
  await staffLogin(page, 'registrar')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/reports')
  await expect(page.getByRole('link', { name: /Farmer registrations/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Farmer payments/ })).toHaveCount(0)
  await page.goto('/reports/farmer-payments')
  await expect(page.getByText('Report not available')).toBeVisible()
  await page.goto('/admin/settings/notifications')
  await expect(page).toHaveURL(/\/unauthorized$/)
})
