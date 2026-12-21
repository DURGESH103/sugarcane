import { expect, test } from '@playwright/test'
import { signOut, staffLogin } from './support'

test('accountant sees only their own menu and is refused admin pages', async ({ page }) => {
  await staffLogin(page, 'accountant')
  await expect(page).toHaveURL(/\/staff$/)

  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Users' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Audit trail' })).toHaveCount(0)

  await page.goto('/admin/users')
  await expect(page).toHaveURL(/\/unauthorized$/)
  await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible()
})

test('staff accounts cannot use the admin sign-in', async ({ page }) => {
  await staffLogin(page, 'accountant', undefined, '/admin/login')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/login$/)
})

test('signed-out users are sent to sign in, then back to the page they asked for', async ({ page }) => {
  await page.goto('/admin/audit-logs')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Username or email').fill('manager')
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(process.env.E2E_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/admin\/audit-logs$/)
})

test('session survives a page reload and ends on sign-out', async ({ page }) => {
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ravi')

  await signOut(page)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)
})
