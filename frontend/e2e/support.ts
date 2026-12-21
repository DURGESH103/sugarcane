import { readFileSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'

/** Password of every seeded demo user for this run (generated in playwright.config.ts). */
export const PASSWORD = process.env.E2E_PASSWORD!

export const FARMER_MOBILE = '9800000007'

export async function staffLogin(page: Page, username: string, password = PASSWORD, path = '/login') {
  await page.goto(path)
  await page.getByLabel('Username or email').fill(username)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
}

const OTP_MESSAGE = /^(\d{6}) is your SugarCane Connect /

/**
 * Reads the newest verification code sent to `mobile` from the file SMS backend.
 * Call it after the page shows the code field: the SMS is written before that response returns.
 */
export async function latestSmsCode(mobile: string): Promise<string> {
  let code: string | undefined
  await expect
    .poll(
      () => {
        let lines: string[]
        try {
          lines = readFileSync(process.env.E2E_SMS_FILE!, 'utf-8').trim().split('\n').filter(Boolean)
        } catch {
          return undefined
        }
        const messages = lines.map((line) => JSON.parse(line) as { to: string; message: string })
        // Only verification-code messages: others (e.g. approval SMS) also contain 6-digit numbers.
        const last = messages.filter((m) => m.to.endsWith(mobile) && OTP_MESSAGE.test(m.message)).at(-1)
        code = last?.message.match(OTP_MESSAGE)?.[1]
        return code
      },
      { message: `an SMS code for ${mobile}` },
    )
    .toBeTruthy()
  return code!
}
