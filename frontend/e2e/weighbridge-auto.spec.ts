import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { createArrivedDelivery, signOut, staffLogin, uniqueVehicle } from './support'

// The real agent (weighbridge-agent/) runs in simulator mode; the test "drives a vehicle on" by
// writing the simulator's control file. Nothing in the browser touches the device.
const root = path.resolve(import.meta.dirname, '..', '..')
const python = process.env.E2E_PYTHON ?? path.join(root, 'backend', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const workDir = mkdtempSync(path.join(tmpdir(), 'sc-agent-'))
const control = path.join(workDir, 'scale.json')
let agent: ChildProcess | undefined

const putOnScale = (kg: number) => writeFileSync(control, JSON.stringify({ weight_kg: kg }))

test.afterAll(async () => {
  if (agent && agent.exitCode === null) {
    const exited = new Promise((resolve) => agent!.once('exit', resolve))
    agent.kill()
    await exited // Windows keeps the queue file locked until the process has gone
  }
  rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

test('manager connects a simulated weighbridge; the operator weighs from its live reading', async ({ page, request }) => {
  test.slow()
  const vehicle = uniqueVehicle('BR01A')
  const delivery = await createArrivedDelivery(request, vehicle)
  const shown = vehicle.replace(/^([A-Z]{2})(\d{2})([A-Z]+)(\d+)$/, '$1 $2 $3 $4')
  putOnScale(0)

  // Manager: add the device and issue the agent's key
  await staffLogin(page, 'manager', undefined, '/admin/login')
  await expect(page).toHaveURL(/\/admin$/)
  await page.goto('/weighbridge/devices')
  await page.getByRole('button', { name: 'Add weighbridge' }).click()
  const form = page.getByRole('form', { name: 'Weighbridge' })
  await form.getByLabel('Code').fill('WB-SIM')
  await form.getByLabel('Name').fill('Simulated weighbridge')
  await form.getByLabel('Capacity (kg)').fill('60000')
  await form.getByLabel('Minimum (kg)').fill('200')
  await form.getByLabel('Connected by').selectOption('SIMULATOR')
  await form.getByRole('button', { name: 'Add weighbridge' }).click()
  await expect(form).toBeHidden()
  await page.getByRole('link', { name: /WB-SIM/ }).click()
  await page.getByRole('button', { name: 'Issue agent key' }).click()
  await page.getByRole('dialog', { name: 'Issue an agent key?' }).getByRole('button', { name: 'Issue key' }).click()
  const key = (await page.getByTestId('agent-key').textContent())!.trim()
  expect(key).toMatch(/^wbk_/)
  await page.getByRole('button', { name: 'Done' }).click()

  agent = spawn(
    python,
    [
      '-m',
      'weighbridge_agent',
      '--api-url',
      `http://127.0.0.1:${process.env.E2E_API_PORT ?? '8001'}/api/v1`,
      '--simulator-control',
      control,
      '--queue',
      path.join(workDir, 'q.sqlite3'),
    ],
    {
      cwd: path.join(root, 'weighbridge-agent'),
      env: { ...process.env, WEIGHBRIDGE_AGENT_KEY: key },
      stdio: 'ignore',
    },
  )
  await expect(page.getByText('Online').first()).toBeVisible({ timeout: 20_000 })
  await signOut(page)

  // Operator: gross from the live, stable reading
  await staffLogin(page, 'weighbridge')
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto('/weighbridge/desk')
  const chooser = page.getByRole('combobox', { name: 'Weighbridge' })
  if (await chooser.isVisible()) await chooser.selectOption({ label: 'WB-SIM — Simulated weighbridge' })
  await page.getByRole('searchbox', { name: 'Find a vehicle or delivery' }).fill(delivery.delivery_number)
  await page
    .getByRole('list', { name: 'Vehicles waiting for gross weight' })
    .getByRole('button', { name: new RegExp(shown) })
    .click()

  putOnScale(24560)
  await expect(page.getByText('Stable — ready to capture')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Capture gross 24,560 kg' }).click()
  await expect(page.getByText('Gross weight captured')).toBeVisible()

  // The vehicle unloads and comes back empty
  putOnScale(0)
  await page.waitForTimeout(1500)
  putOnScale(8120)
  await page
    .getByRole('list', { name: 'Vehicles waiting for tare weight' })
    .getByRole('button', { name: new RegExp(shown) })
    .click()
  await expect(page.getByRole('button', { name: 'Capture tare 8,120 kg' })).toBeEnabled({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Capture tare 8,120 kg' }).click()
  await expect(page.getByText('16,440 kg')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm weighment' }).click()
  await expect(page.getByText(`Delivery ${delivery.delivery_number} is accepted`)).toBeVisible()
  await page.getByText('Original device reading').first().click()
  await expect(page.getByText('ST,GS,+24560kg')).toBeVisible()

  // A cable fault shows on the desk without the browser touching hardware
  writeFileSync(control, JSON.stringify({ fail: true }))
  await page.goto('/weighbridge/desk')
  await expect(page.getByText(/No signal from the weighbridge|Connection problem/).first()).toBeVisible({ timeout: 40_000 })
})
