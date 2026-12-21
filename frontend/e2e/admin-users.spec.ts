import { expect, test } from '@playwright/test'
import { PASSWORD, signOut, staffLogin } from './support'

test.describe.configure({ mode: 'serial' })

const newUser = {
  fullName: 'Pooja Gaikwad',
  username: `pooja${Date.now().toString(36).slice(-5)}`,
  mobile: '9822011223',
  tempPassword: `Temp-${Math.random().toString(36).slice(2, 10)}9q`,
  finalPassword: `Fresh-${Math.random().toString(36).slice(2, 10)}4w`,
}

test('rejects a wrong password with a clear message', async ({ page }) => {
  await staffLogin(page, 'admin', 'not-the-password-1', '/admin/login')
  await expect(page.getByRole('alert')).toContainText(/incorrect/i)
  await expect(page).toHaveURL(/\/admin\/login$/)
})

test('super admin creates a staff user, then signs out', async ({ page }) => {
  await staffLogin(page, 'admin', PASSWORD, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Asha')

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Users' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Users' }).getByText('@accountant')).toBeVisible()

  await page.getByRole('button', { name: 'New user' }).click()
  const form = page.getByRole('form', { name: 'Create user' })
  await form.getByLabel('Full name').fill(newUser.fullName)
  await form.getByLabel('Role').selectOption({ label: 'Registration Officer' })
  await form.getByLabel('Username').fill(newUser.username)
  await form.getByLabel('Mobile number').fill(newUser.mobile)
  await form.getByRole('textbox', { name: 'Temporary password' }).fill(newUser.tempPassword)
  await expect(form.getByLabel('Require a password change at first sign-in')).toBeChecked()
  await form.getByRole('button', { name: 'Create user' }).click()

  await expect(form).toBeHidden()
  const row = page
    .getByRole('table', { name: 'Users' })
    .getByRole('row')
    .filter({ hasText: `@${newUser.username}` })
  await expect(row).toContainText('Registration Officer')
  await expect(row).toContainText('Password change pending')

  await signOut(page)
})

test('new user must replace the temporary password before using the system', async ({ page }) => {
  await staffLogin(page, newUser.username, newUser.tempPassword)
  await expect(page).toHaveURL(/\/change-password$/)
  await expect(page.getByText('Password change required')).toBeVisible()

  await page.getByLabel('Current password').fill(newUser.tempPassword)
  await page.getByRole('textbox', { name: 'New password', exact: true }).fill(newUser.finalPassword)
  await page.getByLabel('Confirm new password').fill(newUser.finalPassword)
  await page.getByRole('button', { name: 'Save and continue' }).click()

  await expect(page).toHaveURL(/\/staff$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Pooja')
  await signOut(page)

  // The temporary password no longer works; the new one does.
  await staffLogin(page, newUser.username, newUser.tempPassword)
  await expect(page.getByRole('alert')).toBeVisible()
  await staffLogin(page, newUser.username, newUser.finalPassword)
  await expect(page).toHaveURL(/\/staff$/)
})
