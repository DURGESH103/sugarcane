import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { FARMER_MOBILE, PASSWORD, APPROVED_FARMER, createAcceptedDelivery, isoDate, signOut, staffLogin, uniqueVehicle } from './support'

// Named to run after the procurement and weighbridge specs, which open the season these use.
test('rate approval, credit posting, partial payment by two people, receipt, and the farmer sees it', async ({ page, request }) => {
  test.slow()
  const delivery = await createAcceptedDelivery(request, uniqueVehicle('BR05F'), 20000, 8000) // 12 t net

  // Accounts manager drafts the rate and sends it for approval
  await staffLogin(page, 'accounts')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/finance/rates')
  await page.getByRole('button', { name: 'New rate' }).click()
  const form = page.getByRole('form', { name: 'Cane rate' })
  await form.getByLabel('Rate per tonne (₹)').fill('3400')
  await form.getByLabel('Effective from').fill(isoDate(-200))
  await form.getByLabel('Notification or decision').fill('FRP notification 2026-27')
  await form.getByRole('button', { name: 'Save draft' }).click()
  await expect(form).toBeHidden()
  await page.getByRole('button', { name: 'Send for approval' }).first().click()
  await expect(page.getByRole('table').getByText('Waiting for approval').first()).toBeVisible()
  await signOut(page)

  // Factory manager approves it
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.goto('/finance/rates?status=PENDING')
  await page.getByRole('button', { name: 'Approve' }).first().click()
  await page.getByRole('dialog', { name: 'Approve rate' }).getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Rate approved')).toBeVisible()
  await signOut(page)

  // Accountant posts credits and prepares a part payment
  await staffLogin(page, 'accountant')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/finance/calculation?state=READY')
  await expect(page.getByRole('link', { name: delivery.delivery_number })).toBeVisible()
  await expect(page.getByRole('cell', { name: '₹40,800.00' }).first()).toBeVisible() // 12 t × ₹3,400
  await page.getByRole('button', { name: /^Post \d+ credit/ }).click()
  await page.getByRole('dialog', { name: 'Post cane credits' }).getByRole('button', { name: 'Post credits' }).click()
  await expect(page.getByText('Credits posted')).toBeVisible()

  await page.goto('/finance/payments')
  await page.getByRole('button', { name: 'Prepare payment' }).click()
  const pay = page.getByRole('form', { name: 'Prepare payment' })
  await pay.getByRole('searchbox', { name: 'Search farmer' }).fill(APPROVED_FARMER)
  await pay.getByRole('button', { name: new RegExp(APPROVED_FARMER) }).click()
  await expect(pay.getByText('Can be paid now')).toBeVisible()
  await pay.getByLabel('Amount (₹)').fill('10000')
  await pay.getByRole('button', { name: 'Prepare payment' }).click()
  await expect(page.getByText('You prepared this payment; someone else must approve it.')).toBeVisible()
  const paymentUrl = page.url()
  const number = (await page.getByRole('heading', { level: 1 }).textContent())!
  expect(number).toMatch(/^PAY-\d{4}-\d{6}$/)
  await signOut(page)

  // Accounts manager approves the payment
  await staffLogin(page, 'accounts')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto(paymentUrl)
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog', { name: 'Approve payment' }).getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Payment approved').first()).toBeVisible()
  await signOut(page)

  // Accountant records the bank's confirmation and prints the receipt
  await staffLogin(page, 'accountant')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto(paymentUrl)
  await page.getByRole('button', { name: 'Record as paid' }).click()
  const paid = page.getByRole('dialog', { name: 'Record as paid' })
  await paid.getByLabel(/Bank reference/).fill(`UTR${Date.now()}`)
  await paid.getByRole('button', { name: 'Record as paid' }).click()
  await expect(page.getByText('Recorded as paid').first()).toBeVisible()
  await page.evaluate('window.print = () => undefined')
  await page.getByRole('button', { name: 'Receipt' }).click()
  const receipt = page.getByRole('article', { name: 'Payment receipt' })
  await expect(receipt.getByText('Original')).toBeVisible()
  await expect(receipt.getByText('₹10,000.00').first()).toBeVisible()
  await signOut(page)

  // The farmer sees the payment and the remaining balance in the portal
  await page.goto('/farmer/login')
  await page.getByLabel('Mobile number').fill(FARMER_MOBILE)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/farmer$/)
  await page.getByRole('navigation', { name: 'Farmer navigation' }).getByRole('link', { name: 'Payments' }).first().click()
  await expect(page.getByText('Payments received')).toBeVisible()
  await expect(page.getByText('− ₹10,000.00').first()).toBeVisible()
  await expect(page.getByText(/Rates applied: All varieties ₹3,400.00\/t/)).toBeVisible()
  await page.getByRole('link', { name: `Receipt ${number}` }).click()
  await expect(page.getByRole('article', { name: 'Payment receipt' }).getByText(number)).toBeVisible()

  // Approval and payment each sent the farmer an in-app notice (and the payment an SMS)
  await page.goto('/farmer/notifications')
  await expect(page.getByText('Payment approved').first()).toBeVisible()
  await expect(page.getByText('Payment made').first()).toBeVisible()
  await expect(page.getByText(new RegExp(`payment ${number} of Rs 10000.00 was paid`, 'i')).first()).toBeVisible()
  const sms = readFileSync(process.env.E2E_SMS_FILE!, 'utf-8')
  expect(sms).toContain(`payment ${number} of Rs 10000.00 was paid`)
})
