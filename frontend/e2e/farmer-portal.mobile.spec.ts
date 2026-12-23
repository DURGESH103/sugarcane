import { expect, test, type Browser, type Page } from '@playwright/test'
import { FARMER_MOBILE, createAcceptedDelivery, latestSmsCode, staffLogin, uniqueVehicle } from './support'

async function farmerSmsLogin(page: Page) {
  await page.goto('/farmer/login')
  await page.getByRole('radio', { name: 'SMS code' }).click()
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByLabel('Verification code')).toBeVisible()
  await page.getByLabel('Verification code').fill(await latestSmsCode(FARMER_MOBILE))
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
}

/** A staff member working at a desk, in their own browser session. */
async function staffPage(browser: Browser, username: string) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const page = await context.newPage()
  await staffLogin(page, username)
  await expect(page).toHaveURL(/\/staff$/)
  return { page, close: () => context.close() }
}

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Farmer navigation' }).last().getByRole('link', { name, exact: true })

test('farmer checks a weighment slip, raises a complaint and the office resolves it', async ({ page, request, browser }) => {
  test.slow()
  const delivery = await createAcceptedDelivery(request, uniqueVehicle('BR22P'), 18000, 6000)
  await farmerSmsLogin(page)

  // Dashboard: real figures and the new delivery among the latest ones.
  await expect(page.getByRole('heading', { level: 1, name: 'Ganesh More' })).toBeVisible()
  await expect(page.getByText('Cane accepted')).toBeVisible()
  for (const name of ['Home', 'Cane', 'Payments', 'Help', 'Me']) await expect(tab(page, name)).toBeVisible()
  await page.getByRole('link', { name: new RegExp(delivery.delivery_number) }).click()

  // Delivery detail with the slip: 18,000 - 6,000 = 12,000 kg.
  await expect(page.getByRole('heading', { name: delivery.delivery_number })).toBeVisible()
  await expect(page.getByText('Weighment slip')).toBeVisible()
  await expect(page.getByRole('cell', { name: /12,000 kg/ })).toBeVisible()
  await expect(page.getByText('Weight entered by the operator')).toBeVisible() // weighed manually by the helper

  // Complaint about this delivery, prefilled from the slip.
  await page.getByRole('button', { name: 'Report a problem with this delivery' }).click()
  await expect(page.getByLabel('What is it about?')).toHaveValue('WEIGHMENT')
  await expect(page.getByLabel('Which delivery?')).toHaveValue(String(delivery.id))
  await page.getByRole('button', { name: 'Send complaint' }).click()
  await expect(page.getByText('Write at least 5 characters')).toBeVisible()
  await page.getByLabel('Short title').fill('Tare weight looks too high')
  await page.getByLabel('What happened?').fill('My trolley weighs about 5,500 kg empty, the slip says 6,000 kg.')
  await page.getByRole('button', { name: 'Send complaint' }).click()
  await expect(page.getByText('Complaint sent')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tare weight looks too high' })).toBeVisible()
  const number = (await page.getByText(/^CMP-\d{4}-\d{6}$/).textContent())!

  // The office answers from the support inbox: an internal note first, then the resolution.
  const staff = await staffPage(browser, 'registrar')
  await staff.page.goto('/support')
  await staff.page
    .getByRole('link', { name: /Tare weight looks too high/ })
    .first()
    .click()
  await expect(staff.page.getByText(number).first()).toBeVisible()
  await staff.page.getByLabel('Internal note (not shown to the farmer)').check()
  await staff.page.getByLabel('Internal note', { exact: true }).fill('Check the tare log for this trolley.')
  await staff.page.getByRole('button', { name: 'Save note' }).click()
  await expect(staff.page.getByText('Internal note saved')).toBeVisible()
  await staff.page.getByLabel('Reply to the farmer').fill('We re-weighed the empty trolley: 5,600 kg. The slip is corrected.')
  await staff.page.getByLabel('Change status').selectOption('RESOLVED')
  await staff.page.getByRole('button', { name: 'Send' }).click()
  await expect(staff.page.getByText('Resolved; the farmer gets an SMS')).toBeVisible()
  await staff.close()

  // The farmer sees the public reply (never the internal note) and closes the complaint.
  await page.reload()
  await expect(page.getByText('We re-weighed the empty trolley: 5,600 kg. The slip is corrected.')).toBeVisible()
  await expect(page.getByText('Check the tare log for this trolley.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Yes, close it' }).click()
  await page.getByRole('dialog', { name: 'Close the complaint?' }).getByRole('button', { name: 'Close complaint' }).click()
  await expect(page.getByText(/This complaint is closed/)).toBeVisible()

  // Help lists it as closed.
  await tab(page, 'Help').click()
  await expect(page.getByRole('link', { name: new RegExp(`Tare weight looks too high.*${number}`) })).toContainText('Closed')
})

test('farmer asks for an address change and it applies only after the office approves', async ({ page, browser }) => {
  test.slow()
  const newAddress = `House ${Date.now() % 1000}, Temple Road`
  await farmerSmsLogin(page)
  await tab(page, 'Me').click()
  await page.getByRole('link', { name: /My farmer record/ }).click()
  await page.getByRole('button', { name: 'Change my details' }).click()

  const drawer = page.getByRole('dialog', { name: 'Change my details' })
  await drawer.getByRole('button', { name: 'Send request' }).click()
  await expect(drawer.getByText(/at least 5 characters/)).toBeVisible()
  await drawer.getByLabel('House, street or locality').fill(newAddress)
  await drawer.getByLabel('Why should these details change?').fill('We moved house last month')
  await drawer.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Request sent')).toBeVisible()

  // Still the old address; the request waits for review.
  await expect(page.getByText(newAddress, { exact: false }).first()).toBeVisible() // in the request summary
  await expect(page.getByText('Waiting for review', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change my details' })).toBeDisabled()

  const staff = await staffPage(browser, 'registrar')
  await staff.page.goto('/farmers/change-requests')
  const card = staff.page.getByRole('listitem').filter({ hasText: newAddress })
  await card.getByRole('button', { name: 'Approve and apply' }).click()
  const dialog = staff.page.getByRole('dialog', { name: /^Approve PCR-/ })
  await dialog.getByLabel('Remarks').fill('Checked with the village record')
  await dialog.getByRole('button', { name: 'Approve and apply' }).click()
  await expect(staff.page.getByText('Change applied')).toBeVisible()
  await staff.close()

  await page.reload()
  await expect(page.getByText('Approved and applied', { exact: true })).toBeVisible()
  await expect(page.getByText(new RegExp(`^${newAddress},`))).toBeVisible() // the record itself now
  await expect(page.getByRole('button', { name: 'Change my details' })).toBeEnabled()
})

test('farmer downloads the statement and reads saved data offline', async ({ page, context }) => {
  test.slow()
  await farmerSmsLogin(page)

  await tab(page, 'Payments').click()
  await expect(page.getByRole('heading', { name: 'My payments' })).toBeVisible()
  const pdf = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Statement PDF' }).click()
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/)
  const csv = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Statement CSV' }).click()
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/)

  // Load the home screen, let the app shell and the data be saved on the phone, then lose the signal.
  await tab(page, 'Home').click()
  await expect(page.getByText('Cane accepted')).toBeVisible()
  const latest = (await page.getByRole('link', { name: /DL-/ }).first().textContent())!.match(/DL-[A-Z0-9]+-\d{6}/)![0]
  await page.evaluate('navigator.serviceWorker.ready.then(() => true)')
  await page.waitForTimeout(1500) // the offline copy is written a moment after the data arrives
  await context.setOffline(true)
  await page.reload()

  await expect(page.getByText(/You are offline/)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Ganesh More' })).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(latest) })).toBeVisible()

  // Back online: the session is renewed and the banner goes away.
  await context.setOffline(false)
  await expect(page.getByText(/You are offline|Connecting/)).toHaveCount(0)

  // Signing out removes the saved copy from the phone.
  await tab(page, 'Me').click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/farmer\/login$/)
  expect(await page.evaluate(() => [localStorage.getItem('sc-farmer-cache'), localStorage.getItem('sc-farmer-user')])).toEqual([null, null])
})
