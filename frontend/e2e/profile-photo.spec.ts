import { expect, test, type Page } from '@playwright/test'
import { pngFile } from './files'
import { FARMER_MOBILE, latestSmsCode, staffLogin } from './support'

async function addChangeAndRemovePhoto(page: Page) {
  const menuPhoto = page.getByRole('button', { name: /Account menu/ }).locator('img')
  await expect(page.getByRole('button', { name: 'Add photo' })).toBeVisible()
  await expect(menuPhoto).toHaveCount(0)

  // Not an image: refused before upload
  await page.getByLabel('Profile photo file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.getByRole('alert').filter({ hasText: 'Choose a JPEG or PNG photo.' })).toBeVisible()

  await page.getByLabel('Profile photo file').setInputFiles(pngFile('me.png', 300, 200))
  await expect(page.getByText('Photo added')).toBeVisible()
  await expect(menuPhoto).toBeVisible()
  await expect(menuPhoto).toHaveAttribute('src', /^data:image\/jpeg/)

  // Stays after a reload (fetched with the session)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Change photo' })).toBeVisible()
  await expect(menuPhoto).toBeVisible()

  await page.getByLabel('Profile photo file').setInputFiles(pngFile('again.png', 120, 240, [200, 60, 40]))
  await expect(page.getByText('Photo changed')).toBeVisible()

  await page.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Photo removed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add photo' })).toBeVisible()
  await expect(menuPhoto).toHaveCount(0)
}

test('a staff member adds, changes and removes their profile photo', async ({ page }) => {
  await staffLogin(page, 'registrar')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/profile')
  await addChangeAndRemovePhoto(page)
})

test('a farmer adds a profile photo from the portal', async ({ page }) => {
  await page.goto('/farmer/login')
  await page.getByRole('radio', { name: 'SMS code' }).click()
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('button', { name: 'Send code' }).click()
  await page.getByLabel('Verification code').fill(await latestSmsCode(FARMER_MOBILE))
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
  await page.goto('/farmer/profile')
  await addChangeAndRemovePhoto(page)
})
