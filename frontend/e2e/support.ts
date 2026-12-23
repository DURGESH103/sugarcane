import { readFileSync } from 'node:fs'
import { expect, type APIRequestContext, type Page } from '@playwright/test'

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

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? '8001'}/api/v1`

function isoDate(offsetDays: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/**
 * Makes sure an active season and the cane variety used by the tests exist, through the real API
 * as the demo administrator. The desktop procurement spec creates them through the UI; this lets
 * the mobile spec also run on its own.
 */
export async function ensureProcurementSetup(request: APIRequestContext) {
  const login = await request.post(`${API}/auth/login/`, { data: { portal: 'admin', identifier: 'admin', password: PASSWORD } })
  expect(login.ok()).toBeTruthy()
  const headers = { Authorization: `Bearer ${(await login.json()).data.access}` }
  const seasons = (await (await request.get(`${API}/seasons/`, { headers })).json()).data as { id: number; status: string }[]
  if (!seasons.some((s) => s.status === 'ACTIVE')) {
    const created = await request.post(`${API}/seasons/`, {
      headers,
      data: { name: E2E_SEASON.name, code: E2E_SEASON.code, start_date: isoDate(-60), end_date: isoDate(150) },
    })
    expect(created.ok()).toBeTruthy()
    const opened = await request.post(`${API}/seasons/${(await created.json()).data.id}/open/`, { headers, data: {} })
    expect(opened.ok()).toBeTruthy()
  }
  const varieties = (await (await request.get(`${API}/cane-varieties/`, { headers })).json()).data as { code: string }[]
  if (!varieties.some((v) => v.code === E2E_VARIETY)) {
    expect((await request.post(`${API}/cane-varieties/`, { headers, data: { code: E2E_VARIETY } })).ok()).toBeTruthy()
  }
}

export const E2E_SEASON = { name: '2026-27', code: '2627' }
export const E2E_VARIETY = 'Co 0238'
/** Seeded by seed_demo_users / seed_demo_farmers: approved, and still pending. */
export const APPROVED_FARMER = 'Ganesh More'
export const PENDING_FARMER = 'Sunanda Vilas Shinde'
export { isoDate }

/** Signs in to the API as a demo user and returns the Authorization header. */
export async function apiAuth(request: APIRequestContext, username = 'admin') {
  const portal = username === 'admin' || username === 'manager' ? 'admin' : 'staff'
  const login = await request.post(`${API}/auth/login/`, { data: { portal, identifier: username, password: PASSWORD } })
  expect(login.ok()).toBeTruthy()
  return { Authorization: `Bearer ${(await login.json()).data.access}` }
}

/** A weighbridge for the tests (a simulator, so it can be active without a real protocol). */
export async function ensureDevice(request: APIRequestContext, code: string) {
  const headers = await apiAuth(request)
  const devices = (await (await request.get(`${API}/weighbridge/devices/`, { headers })).json()).data as { id: number; code: string }[]
  const found = devices.find((d) => d.code === code)
  if (found) return found
  const created = await request.post(`${API}/weighbridge/devices/`, {
    headers,
    data: { code, name: `Test weighbridge ${code}`, connection_type: 'SIMULATOR', capacity_kg: '60000', min_weight_kg: '200' },
  })
  expect(created.ok()).toBeTruthy()
  return (await created.json()).data as { id: number; code: string }
}

/** Registers a delivery for the approved demo farmer whose vehicle has arrived at the gate. */
export async function createArrivedDelivery(request: APIRequestContext, vehicleNumber: string) {
  await ensureProcurementSetup(request)
  const headers = await apiAuth(request)
  const farmers = (await (await request.get(`${API}/farmers/`, { headers, params: { search: APPROVED_FARMER } })).json()).data as { id: number }[]
  const varieties = (await (await request.get(`${API}/cane-varieties/`, { headers })).json()).data as { id: number; code: string }[]
  const vehicle = await request.post(`${API}/vehicles/`, { headers, data: { registration_number: vehicleNumber, vehicle_type: 'TRUCK' } })
  expect(vehicle.ok()).toBeTruthy()
  const delivery = await request.post(`${API}/deliveries/`, {
    headers,
    data: {
      farmer: farmers[0]!.id,
      variety: varieties.find((v) => v.code === E2E_VARIETY)!.id,
      vehicle: (await vehicle.json()).data.id,
      record_arrival: true,
    },
  })
  expect(delivery.ok()).toBeTruthy()
  return (await delivery.json()).data as { id: number; delivery_number: string }
}

export function uniqueVehicle(prefix: string) {
  return `${prefix}${String(Date.now()).slice(-4)}`
}

/** An arrived delivery weighed manually through the API (gross, tare, confirm), so it is accepted. */
export async function createAcceptedDelivery(request: APIRequestContext, vehicleNumber: string, grossKg: number, tareKg: number) {
  const delivery = await createArrivedDelivery(request, vehicleNumber)
  const device = await ensureDevice(request, 'WB-F')
  const headers = await apiAuth(request)
  const notes = 'Weighed for the finance test'
  const gross = await request.post(`${API}/weighments/`, {
    headers,
    data: { delivery: delivery.id, device: device.id, source: 'MANUAL', weight_kg: String(grossKg), notes },
  })
  expect(gross.ok()).toBeTruthy()
  const id = (await gross.json()).data.id
  expect(
    (await request.post(`${API}/weighments/${id}/tare/`, { headers, data: { device: device.id, source: 'MANUAL', weight_kg: String(tareKg), notes } })).ok(),
  ).toBeTruthy()
  expect((await request.post(`${API}/weighments/${id}/confirm/`, { headers, data: {} })).ok()).toBeTruthy()
  return delivery
}
