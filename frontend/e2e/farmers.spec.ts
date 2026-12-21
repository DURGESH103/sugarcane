import { expect, test } from '@playwright/test'
import { pngFile, uniqueMobile } from './files'
import { FARMER_MOBILE, PASSWORD, latestSmsCode, signOut, staffLogin } from './support'

// Seeded by seed_demo_farmers: a self-registration waiting for review (no documents yet).
const APPLICANT = { name: 'Sakharam Dnyanu Jadhav', mobile: '9800000011' }

test('officer verifies a registration, manager approves it, farmer signs in with the new Farmer ID', async ({ page }) => {
  test.slow()
  // Registration officer: documents, bank details, verification
  await staffLogin(page, 'registrar')
  await page.getByRole('navigation').getByRole('link', { name: 'Pending registrations' }).click()
  await page.getByRole('link', { name: APPLICANT.name }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: APPLICANT.name })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Verify registration' })).toBeDisabled()

  for (const [type, file] of [
    ['Identity proof', pngFile('id.png')],
    ['Bank passbook or cancelled cheque', pngFile('bank.png', 70, 50, [10, 90, 200])],
  ] as const) {
    await page.getByRole('button', { name: 'Upload' }).click()
    const upload = page.getByRole('dialog', { name: 'Upload document' })
    await upload.getByLabel('Document type').selectOption({ label: type })
    await upload.getByLabel(`${type}: choose file`).setInputFiles(file)
    await upload.getByRole('button', { name: 'Upload', exact: true }).click()
    await expect(upload).toBeHidden()
  }

  for (const type of ['Identity proof', 'Bank passbook or cancelled cheque']) {
    await page.getByRole('button', { name: `Review ${type}` }).click()
    const viewer = page.getByRole('dialog', { name: new RegExp(`^${type}`) })
    await expect(viewer.getByRole('img')).toBeVisible() // the private file loads with the session
    await viewer.getByRole('button', { name: 'Verify' }).click()
    await expect(viewer).toBeHidden()
  }

  await page.getByRole('button', { name: 'Mark verified' }).click()
  await page.getByRole('dialog', { name: 'Mark bank details verified?' }).getByRole('button', { name: 'Mark verified' }).click()
  await expect(page.getByText(/^Verified by .+ on /)).toBeVisible() // bank details

  await expect(page.getByText('All checks are complete.')).toBeVisible()
  await page.getByRole('button', { name: 'Verify registration' }).click()
  await page.getByRole('dialog', { name: 'Verify registration' }).getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByText('Verified', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0) // officers cannot approve
  await signOut(page)

  // Factory manager: approval
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.goto('/farmers/pending?stage=approval')
  await page.getByRole('link', { name: APPLICANT.name }).first().click()
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog', { name: 'Approve farmer' }).getByRole('button', { name: 'Approve' }).click()
  const farmerId = page.getByText(/^SCF-\d{6}$/).first()
  await expect(farmerId).toBeVisible()
  const code = (await farmerId.textContent())!
  await signOut(page)

  // The farmer signs in by SMS and sees the Farmer ID
  await page.goto('/farmer/login')
  await page.getByRole('radio', { name: 'SMS code' }).click()
  await page.getByLabel('Mobile number').fill(APPLICANT.mobile)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByLabel('Verification code')).toBeVisible()
  await page.getByLabel('Verification code').fill(await latestSmsCode(APPLICANT.mobile))
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
  await expect(page.getByText(code).first()).toBeVisible()
  await page.goto('/farmer/record')
  await expect(page.getByRole('heading', { level: 1, name: APPLICANT.name })).toBeVisible()
  await expect(page.getByText(code)).toBeVisible()
})

test('staff add a farmer at the office; a mobile number already in use is refused', async ({ page }) => {
  await staffLogin(page, 'registrar')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/farmers/new')
  await page.getByLabel('Full name').fill('Vitthal Maruti Kadam')
  await page.getByLabel("Father's or husband's name").fill('Maruti Kadam')
  await page.getByLabel('Mobile number').fill('9800000012') // belongs to a pending application
  await page.getByLabel('District').selectOption({ label: 'Kolhapur' })
  await page.getByLabel('Taluka').selectOption({ label: 'Shirol' })
  await page.getByLabel('Village').selectOption({ label: 'Nandani' })
  await page.getByLabel('House, street or locality').fill('Kadam Mala')
  await page.getByLabel('Account holder name').fill('Vitthal Maruti Kadam')
  const account = `66${uniqueMobile(2).slice(1)}`
  await page.getByRole('textbox', { name: 'Account number', exact: true }).fill(account)
  await page.getByLabel('Re-enter account number').fill(account)
  await page.getByLabel('IFSC code').fill('BKID0000701')
  await page.getByLabel('Bank name').fill('Bank of India')
  await expect(page.getByLabel('Approve now')).toHaveCount(0) // officers cannot approve on creation

  await page.getByRole('button', { name: 'Save farmer' }).click()
  await expect(page.getByText(/This mobile number is already registered/)).toBeVisible()
  await expect(page).toHaveURL(/\/farmers\/new$/)

  await page.getByLabel('Mobile number').fill(uniqueMobile(3))
  await page.getByRole('button', { name: 'Save farmer' }).click()
  await expect(page).toHaveURL(/\/farmers\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Vitthal Maruti Kadam' })).toBeVisible()
  await expect(page.getByText('Pending review').first()).toBeVisible()
  await expect(page.getByText(/Missing: Identity proof, Bank passbook or cancelled cheque/)).toBeVisible()

  // Find it again from the list
  await page.goto('/farmers/list')
  await page.getByLabel('Search farmers').fill('Kadam')
  await expect(page.getByRole('link', { name: 'Vitthal Maruti Kadam' })).toBeVisible()
})

test('farmer pages follow role permissions', async ({ page }) => {
  // Weighbridge operators may look farmers up, nothing more.
  await staffLogin(page, 'weighbridge')
  await page.getByRole('navigation').getByRole('link', { name: 'Farmer list' }).click()
  await expect(page.getByRole('heading', { name: 'Farmer list' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add farmer' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(0)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Pending registrations' })).toHaveCount(0)
  await page.goto('/farmers/new')
  await expect(page).toHaveURL(/\/unauthorized$/)
  await page.goto('/farmers/documents')
  await expect(page).toHaveURL(/\/unauthorized$/)
  await page.goto('/staff')
  await signOut(page)

  // Farmers never reach staff pages. (Password sign-in: an SMS here would start the resend cooldown for other tests.)
  await page.goto('/farmer/login')
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
  await page.goto('/farmers/list')
  await expect(page).not.toHaveURL(/\/farmers\/list/)
})
