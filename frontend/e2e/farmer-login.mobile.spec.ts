import { expect, test } from '@playwright/test'
import { FARMER_MOBILE, PASSWORD, latestSmsCode } from './support'

test('farmer signs in on a phone with a one-time SMS code', async ({ page }) => {
  await page.goto('/farmer/login')
  await page.getByRole('radio', { name: 'SMS code' }).click()
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByLabel('Verification code')).toBeVisible()

  const code = await latestSmsCode(FARMER_MOBILE)
  await page.getByLabel('Verification code').fill(code)
  await page.getByRole('button', { name: 'Verify and sign in' }).click()

  await expect(page).toHaveURL(/\/farmer$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Ganesh More' })).toBeVisible()
  // Bottom tab bar is the farmer's navigation on a phone.
  await expect(page.getByRole('navigation', { name: 'Farmer navigation' }).getByRole('link', { name: 'Home' })).toBeVisible()
})

test('farmer can also sign in with mobile number and password', async ({ page }) => {
  await page.goto('/farmer/login')
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
})

test('a wrong SMS code is refused', async ({ page }) => {
  await page.goto('/farmer/login')
  await page.getByRole('radio', { name: 'SMS code' }).click()
  await page.getByLabel('Mobile number').fill('9800000099')
  await page.getByRole('button', { name: 'Send code' }).click()
  // Unknown numbers get the same response as known ones (no account enumeration).
  await page.getByLabel('Verification code').fill('000000')
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/farmer\/login$/)
})
