import { expect, test } from '@playwright/test'
import { APPROVED_FARMER, FARMER_MOBILE, PASSWORD, apiAuth, signOut, staffLogin } from './support'

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? '8001'}/api/v1`

test('an administrator edits the help page and the farmer sees it', async ({ page }) => {
  const phone = `0231 26${String(Date.now()).slice(-5)}`
  await staffLogin(page, 'admin', PASSWORD, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.getByRole('navigation').getByRole('link', { name: 'Help content' }).click()
  await expect(page.getByRole('heading', { name: 'Farmer help content' })).toBeVisible()

  const contact = page.getByRole('form', { name: 'Factory contact' })
  await contact.getByLabel('Phone', { exact: true }).fill(phone)
  await contact.getByLabel('Office hours').fill('Mon–Sat, 10 am to 5 pm')
  await contact.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Contact details saved')).toBeVisible()

  await page.getByRole('button', { name: 'Add' }).click()
  const drawer = page.getByRole('dialog', { name: 'Add a help question' })
  await drawer.getByRole('textbox', { name: /^Question/ }).fill('Where do I see my weighment slip?')
  await drawer.getByRole('textbox', { name: /^Answer/ }).fill('Open Cane, then Deliveries, and tap the delivery.')
  await drawer.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Help question saved')).toBeVisible()
  await signOut(page)

  await page.goto('/farmer/login')
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
  await page.getByRole('navigation', { name: 'Farmer navigation' }).first().getByRole('link', { name: 'Help', exact: true }).click()
  await expect(page.getByRole('link', { name: phone })).toHaveAttribute('href', `tel:${phone.replace(/\s+/g, '')}`)
  await page.getByText('Where do I see my weighment slip?').click()
  await expect(page.getByText('Open Cane, then Deliveries, and tap the delivery.')).toBeVisible()
})

test('accounts staff download a farmer statement; operators read help content but cannot change it', async ({ page, request }) => {
  const headers = await apiAuth(request)
  const farmers = (await (await request.get(`${API}/farmers/`, { headers, params: { search: APPROVED_FARMER } })).json()).data as { id: number }[]

  await staffLogin(page, 'accounts')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto(`/finance/ledger?farmer=${farmers[0]!.id}`)
  const pdf = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Statement PDF' }).click()
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Complaints' })).toBeVisible()
  await signOut(page)

  // Operators may read complaints (they hold complaints.view) but cannot change the help page.
  await staffLogin(page, 'weighbridge')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/support/content')
  await expect(page.getByRole('heading', { name: 'Farmer help content' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add' })).toHaveCount(0)
  await expect(page.getByLabel('Phone', { exact: true })).toBeDisabled()
})
