import { expect, test } from '@playwright/test'
import { APPROVED_FARMER, E2E_VARIETY, PENDING_FARMER, ensureProcurementSetup, staffLogin } from './support'

test.beforeEach(async ({ request }) => {
  await ensureProcurementSetup(request)
})

test('weighbridge operator registers a delivery on a phone, records arrival and prints the receipt', async ({ page }) => {
  test.slow()
  const vehicleNumber = `BR22E${String(Date.now()).slice(-4)}`

  await staffLogin(page, 'weighbridge')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/deliveries/new')

  // Step 1: farmer. A pending registration is listed but cannot supply cane.
  await page.getByRole('searchbox', { name: 'Search farmer' }).fill(PENDING_FARMER.split(' ')[0]!)
  await expect(page.getByRole('button', { name: new RegExp(PENDING_FARMER) })).toBeDisabled()
  await page.getByRole('searchbox', { name: 'Search farmer' }).fill(APPROVED_FARMER)
  await page.getByRole('button', { name: new RegExp(APPROVED_FARMER) }).click()
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 2: cane. Use the variety directly (the crop path is covered by the backend tests).
  await page.getByRole('radio', { name: /Crop not registered/ }).click()
  await page.getByLabel('Cane variety').selectOption({ label: E2E_VARIETY })
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 3: a vehicle seen for the first time is registered on the spot.
  await page.getByRole('searchbox', { name: 'Search vehicle number' }).fill(vehicleNumber.toLowerCase())
  await page.getByRole('button', { name: `Register ${vehicleNumber} as a new vehicle` }).click()
  const vehicleDialog = page.getByRole('dialog', { name: 'Register vehicle' })
  await expect(vehicleDialog.getByLabel('Registration number')).toHaveValue(vehicleNumber)
  await vehicleDialog.getByLabel('Type').selectOption({ label: 'Tractor with trolley' })
  await vehicleDialog.getByRole('button', { name: 'Register vehicle' }).click()
  await expect(vehicleDialog).toBeHidden()
  await expect(page.getByText('The vehicle is at the factory now')).toBeVisible()
  await page.getByLabel('Driver name').fill('Ram Lal')
  await page.getByLabel('Slip / permit number').fill(`s-${vehicleNumber.slice(-4)}`)
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 4: check and save
  await expect(page.getByText('Check and save')).toBeVisible()
  await page.getByRole('button', { name: 'Save delivery' }).click()
  await expect(page.getByText('Delivery saved')).toBeVisible()
  const number = (await page.getByRole('heading', { level: 1 }).textContent())!
  expect(number).toMatch(/^DL-[A-Z0-9]+-\d{6}$/)
  await expect(page.getByText('At the factory, waiting for weighment')).toBeVisible()
  await expect(page.getByText('Arrived at factory').first()).toBeVisible()

  // The same vehicle cannot start a second delivery while this one is open.
  await page.goto('/deliveries/new')
  await page.getByRole('searchbox', { name: 'Search farmer' }).fill(APPROVED_FARMER)
  await page.getByRole('button', { name: new RegExp(APPROVED_FARMER) }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('radio', { name: /Crop not registered/ }).click()
  await page.getByLabel('Cane variety').selectOption({ label: E2E_VARIETY })
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('searchbox', { name: 'Search vehicle number' }).fill(vehicleNumber)
  await expect(page.getByRole('button', { name: new RegExp(`On delivery ${number}`) })).toBeDisabled()

  // Receipt
  await page.goto('/deliveries/list')
  await page.getByRole('link', { name: number }).first().click()
  await page.evaluate('window.print = () => undefined') // the receipt page opens the print dialog itself
  await page.getByRole('button', { name: 'Print receipt' }).click()
  const receipt = page.getByRole('article', { name: 'Delivery receipt' })
  await expect(receipt).toBeVisible()
  await expect(receipt.getByText('Original')).toBeVisible()
  await expect(receipt.getByText(number)).toBeVisible()
  await expect(receipt.getByText(APPROVED_FARMER)).toBeVisible()
})
