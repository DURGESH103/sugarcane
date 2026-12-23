import { expect, test } from '@playwright/test'
import { createArrivedDelivery, ensureDevice, signOut, staffLogin, uniqueVehicle } from './support'

test('manual weighment on a tablet, slip, and a correction approved by a manager', async ({ page, request }) => {
  test.slow()
  const device = await ensureDevice(request, 'WB-T')
  const vehicle = uniqueVehicle('MH12T')
  const delivery = await createArrivedDelivery(request, vehicle)
  const shown = vehicle.replace(/^([A-Z]{2})(\d{2})([A-Z]+)(\d+)$/, '$1 $2 $3 $4')

  await staffLogin(page, 'weighbridge')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/weighbridge/desk?mode=manual')
  const chooser = page.getByRole('combobox', { name: 'Weighbridge' })
  if (await chooser.isVisible()) await chooser.selectOption(String(device.id))

  // Gross: loaded vehicle
  await page.getByRole('searchbox', { name: 'Find a vehicle or delivery' }).fill(delivery.delivery_number)
  await page
    .getByRole('list', { name: 'Vehicles waiting for gross weight' })
    .getByRole('button', { name: new RegExp(shown) })
    .click()
  await page.getByLabel(/Gross weight \(kg\)/).fill('24560')
  await page.getByLabel(/Reason for manual entry/).fill('Indicator display not working')
  await page.getByRole('button', { name: 'Save gross weight' }).click()
  await expect(page.getByText('Gross weight captured')).toBeVisible()

  // Tare: the same vehicle after unloading
  await page
    .getByRole('list', { name: 'Vehicles waiting for tare weight' })
    .getByRole('button', { name: new RegExp(shown) })
    .click()
  await page.getByLabel(/Tare weight \(kg\)/).fill('30000')
  await page.getByLabel(/Reason for manual entry/).fill('Indicator display not working')
  await page.getByRole('button', { name: 'Save tare weight' }).click()
  await expect(page.getByText(/must be less than the gross/)).toBeVisible()
  await page.getByLabel(/Tare weight \(kg\)/).fill('8120')
  await page.getByRole('button', { name: 'Save tare weight' }).click()

  // Check and confirm
  await expect(page.getByText('16,440 kg')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm weighment' }).click()
  await expect(page.getByText('Weighment confirmed').first()).toBeVisible()
  await expect(page.getByText(`Delivery ${delivery.delivery_number} is accepted`)).toBeVisible()
  const slipNumber = (await page.getByRole('heading', { level: 1 }).textContent())!
  expect(slipNumber).toMatch(/^WS-[A-Z0-9]+-\d{6}$/)
  const recordUrl = page.url().replace(/\?.*$/, '')

  // Digital slip
  await page.evaluate('window.print = () => undefined')
  await page.getByRole('button', { name: 'Print slip' }).click()
  const slip = page.getByRole('article', { name: 'Weighment slip' })
  await expect(slip.getByText('Original')).toBeVisible()
  await expect(slip.getByText('16,440 kg (164.40 qtl)')).toBeVisible()
  await expect(slip.getByText(/Includes a manually entered weight/)).toBeVisible()

  // The operator asks for a correction of the tare
  await page.goto(recordUrl)
  await page.getByRole('button', { name: 'Request correction' }).click()
  const dialog = page.getByRole('dialog', { name: 'Request a weight correction' })
  await dialog.getByLabel('Corrected weight (kg)').fill('8100')
  await dialog.getByLabel('Reason').fill('Tarpaulin was left on the trolley when the tare was taken')
  await dialog.getByRole('button', { name: 'Request correction' }).click()
  await expect(page.getByText('Correction waiting for approval')).toBeVisible()
  await signOut(page)

  // A manager approves it; the original tare stays on record
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.goto('/weighbridge/corrections')
  const row = page.getByRole('listitem').filter({ hasText: slipNumber })
  await row.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog', { name: 'Approve correction' }).getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Correction approved')).toBeVisible()
  await page.goto(recordUrl)
  await expect(page.getByText('16,460 kg').first()).toBeVisible()
  await expect(page.getByText('Originally 8,120 kg')).toBeVisible()
})
