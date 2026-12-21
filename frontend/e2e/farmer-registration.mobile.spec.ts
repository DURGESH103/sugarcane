import { expect, test, type Page } from '@playwright/test'
import { pngFile, uniqueMobile } from './files'
import { latestSmsCode } from './support'

// A new grower registers themselves on a phone, then checks the application.
test.describe.configure({ mode: 'serial' })

const MOBILE = uniqueMobile(1)
let applicationRef = ''

async function verifyMobile(page: Page, mobile: string) {
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(mobile)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByLabel('Verification code')).toBeVisible()
  const code = await latestSmsCode(mobile)
  await page.getByLabel('Verification code').fill(code)
  await page.getByRole('button', { name: 'Verify' }).click()
}

test('a grower registers on a phone with photos of their documents', async ({ page }) => {
  await page.goto('/farmer/login')
  await page.getByRole('link', { name: 'Register as a grower' }).click()
  await expect(page.getByRole('heading', { name: 'Register as a cane grower' })).toBeVisible()
  await verifyMobile(page, MOBILE)

  // Step 1: personal details
  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Full name must have at least 2 characters')).toBeVisible()
  await page.getByLabel('Full name').fill('Baburao Shankar Pawar')
  await page.getByLabel("Father's or husband's name").fill('Shankar Pawar')
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 2: address (Maharashtra is pre-selected)
  await expect(page.getByRole('heading', { name: 'Address' })).toBeVisible()
  await expect(page.getByLabel('State')).toHaveValue(/\d+/)
  await page.getByLabel('District').selectOption({ label: 'Kolhapur' })
  await page.getByLabel('Taluka').selectOption({ label: 'Karveer' })
  await page.getByLabel('Village').selectOption({ label: 'Shiye' })
  await expect(page.getByLabel('PIN code')).toHaveValue('416122')
  await page.getByLabel('House, street or locality').fill('Near the water tank')
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 3: bank account
  await expect(page.getByRole('heading', { name: 'Bank account' })).toBeVisible()
  await page.getByLabel('Account holder name').fill('Baburao Shankar Pawar')
  const account = `55${MOBILE.slice(1)}`
  await page.getByRole('textbox', { name: 'Account number', exact: true }).fill(account)
  await page.getByLabel('Re-enter account number').fill(account)
  await page.getByLabel('IFSC code').fill('sbin0001234')
  await page.getByLabel('Bank name').fill('State Bank of India')
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 4: documents (camera on the identity proof, a file for the bank proof)
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible()
  await page.getByLabel('Identity proof: take photo').setInputFiles(pngFile('voter-id.png'))
  await expect(page.getByRole('img', { name: 'Preview of Identity proof' })).toBeVisible()
  await page.getByLabel('Bank passbook or cancelled cheque: choose file').setInputFiles(pngFile('passbook.png', 80, 60, [200, 180, 40]))
  await expect(page.getByText('passbook.png')).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()

  // Step 5: review and submit
  await expect(page.getByRole('heading', { name: 'Check and submit' })).toBeVisible()
  await expect(page.getByText('Shiye, Tal. Karveer')).toBeVisible()
  await expect(page.getByText(`${'•'.repeat(account.length - 4)}${account.slice(-4)}`)).toBeVisible()
  await page.getByRole('button', { name: 'Submit application' }).click()
  await expect(page.getByText('Confirm that the details are correct.')).toBeVisible()
  await page.getByLabel('The details and documents are correct and belong to me.').check()
  await page.getByRole('button', { name: 'Submit application' }).click()

  await expect(page.getByRole('heading', { name: 'Application submitted' })).toBeVisible()
  applicationRef = (await page.getByText(/^APP-\d{4}-\d{6}$/).textContent()) ?? ''
  expect(applicationRef).toMatch(/^APP-/)
  await expect(page.getByText('Pending review')).toBeVisible()
})

test('the grower checks the application status', async ({ page }) => {
  await page.goto('/register/status')
  await verifyMobile(page, MOBILE)
  await expect(page.getByText(applicationRef)).toBeVisible()
  await expect(page.getByText('Pending review')).toBeVisible()
  await expect(page.getByText('Identity proof')).toBeVisible()
})

test('the same mobile number cannot register twice', async ({ page }) => {
  await page.goto('/register')
  await verifyMobile(page, MOBILE)
  await expect(page.getByRole('heading', { name: 'You have already applied' })).toBeVisible()
  await expect(page.getByText(applicationRef)).toBeVisible()
})
