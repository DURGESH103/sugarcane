import { expect, test } from '@playwright/test'
import { APPROVED_FARMER, E2E_SEASON, E2E_VARIETY, isoDate, signOut, staffLogin } from './support'

test('manager opens the season and lists varieties; the officer records land and a crop', async ({ page }) => {
  test.slow()

  // Factory manager: season and master data
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.getByRole('navigation').getByRole('link', { name: 'Seasons' }).click()
  await expect(page.getByText('No season is active')).toBeVisible()
  await page.getByRole('button', { name: 'Add season' }).first().click()
  const seasonForm = page.getByRole('form', { name: 'Add season' })
  await seasonForm.getByLabel('Season name').fill(E2E_SEASON.name)
  await expect(seasonForm.getByLabel('Short code')).toHaveValue(E2E_SEASON.code) // suggested from the name
  await seasonForm.getByLabel('Starts on').fill(isoDate(-60))
  await seasonForm.getByLabel('Ends on').fill(isoDate(150))
  await seasonForm.getByRole('button', { name: 'Add season' }).click()
  await expect(seasonForm).toBeHidden()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('dialog', { name: 'Open season' }).getByRole('button', { name: 'Open season' }).click()
  await expect(page.getByText('Active', { exact: true }).first()).toBeVisible()

  await page.getByRole('navigation').getByRole('link', { name: 'Varieties and units' }).click()
  await page.getByRole('button', { name: 'Add variety' }).click()
  const varietyForm = page.getByRole('form', { name: 'Cane variety' })
  await varietyForm.getByLabel('Variety code').fill(E2E_VARIETY)
  await varietyForm.getByRole('button', { name: 'Add variety' }).click()
  await expect(page.getByRole('cell', { name: E2E_VARIETY, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add unit' }).click()
  const unitForm = page.getByRole('form', { name: 'Area unit' })
  await unitForm.getByLabel('Name').fill('Bigha')
  await unitForm.getByLabel('Code').fill('BIGHA')
  await unitForm.getByLabel('Size of one unit in hectares').fill('0.2529')
  await unitForm.getByRole('button', { name: 'Add unit' }).click()
  await expect(page.getByRole('cell', { name: 'Bigha', exact: true })).toBeVisible()
  await signOut(page)

  // Registration officer: land for an approved farmer, then this season's crop
  await staffLogin(page, 'registrar')
  await expect(page).toHaveURL(/\/staff$/)
  await page.getByRole('navigation').getByRole('link', { name: 'Farmer list' }).click()
  await page.getByRole('link', { name: APPROVED_FARMER }).first().click()
  await page.getByRole('button', { name: 'Add land' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add land' })).toBeVisible()
  await expect(page.getByText(APPROVED_FARMER).first()).toBeVisible() // the farmer is preselected
  await expect(page.getByRole('combobox', { name: 'Village', exact: true })).not.toHaveValue('') // defaults to the farmer's village
  await page.getByLabel('Survey / khesra number').fill('245/3')
  await page.getByRole('textbox', { name: 'Area', exact: true }).fill('4')
  await page.getByRole('combobox', { name: 'Unit', exact: true }).selectOption({ label: 'Bigha' })
  await page.getByLabel('Irrigation').selectOption({ label: 'Tube well / borewell' })
  await page.getByRole('button', { name: 'Add land' }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Survey 245/3' })).toBeVisible()
  await expect(page.getByText('4 bigha (1.01 ha)')).toBeVisible()
  await page.getByRole('button', { name: 'Register crop' }).first().click()
  const cropForm = page.getByRole('form', { name: 'Register crop' })
  await expect(cropForm.getByLabel('Season')).toHaveValue(/\d+/) // the active season is preselected
  await cropForm.getByLabel('Cane variety').selectOption({ label: E2E_VARIETY })
  await cropForm.getByLabel(/Planted area/).fill('5')
  await cropForm.getByLabel('Planting date').fill(isoDate(-200))
  await cropForm.getByLabel('Expected harvest').fill(isoDate(40))
  await cropForm.getByRole('button', { name: 'Register crop' }).click()
  await expect(cropForm.getByText(/^Only 4 bigha of this land is free/i)).toBeVisible() // more than the plot
  await cropForm.getByLabel(/Planted area/).fill('3.5')
  await cropForm.getByRole('button', { name: 'Register crop' }).click()
  await expect(cropForm).toBeHidden()
  await expect(page.getByText(new RegExp(`^CR-${E2E_SEASON.code}-\\d{6}$`))).toBeVisible()
  await expect(page.getByText('Registered', { exact: true }).first()).toBeVisible()

  // The crop shows on the land dashboard for the season
  await page.getByRole('navigation').getByRole('link', { name: 'Land overview' }).click()
  await expect(page.getByRole('link', { name: E2E_VARIETY })).toBeVisible()
  await expect(page.getByRole('cell', { name: '0.89 ha' })).toBeVisible() // 3.5 bigha × 0.2529
})
