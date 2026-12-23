import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// The suite starts its own API (port 8001, throwaway SQLite DB) and web server (port 5174),
// so it never touches the development database or a dev server already running on 5173.
const API_PORT = process.env.E2E_API_PORT ?? '8001'
const WEB_PORT = process.env.E2E_WEB_PORT ?? '5174'
const backendDir = path.resolve(import.meta.dirname, '..', 'backend')

// Demo-user password: generated per run, never stored in the repository. Workers inherit it.
process.env.E2E_PASSWORD ??= `E2e-${randomBytes(9).toString('base64url')}7k`
process.env.E2E_RUN_ID ??= Date.now().toString(36)
process.env.E2E_SMS_FILE ??= path.join(backendDir, 'e2e-sms-outbox.jsonl')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /\.(mobile|tablet)\.spec\.ts/ },
    // Weighbridge cabins use touchscreens and tablets.
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 }, hasTouch: true }, testMatch: /\.tablet\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /\.mobile\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'node e2e/backend-server.mjs',
      url: `http://127.0.0.1:${API_PORT}/api/v1/health/`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        DJANGO_SETTINGS_MODULE: 'config.settings.dev',
        DB_ENGINE: 'sqlite',
        SQLITE_NAME: 'e2e.sqlite3',
        DEMO_PASSWORD: process.env.E2E_PASSWORD,
        PRIVATE_MEDIA_DIR: 'e2e-private-media',
        SMS_BACKEND: 'apps.notifications.sms.FileSMSBackend',
        SMS_FILE_PATH: process.env.E2E_SMS_FILE,
        CACHE_KEY_PREFIX: `e2e-${process.env.E2E_RUN_ID}`,
        CELERY_TASK_ALWAYS_EAGER: 'true',
        THROTTLE_LOGIN: '200/min',
        THROTTLE_OTP: '200/hour',
        THROTTLE_PASSWORD: '200/hour',
        THROTTLE_REGISTRATION: '200/hour',
        THROTTLE_DEVICE_AGENT: '5000/min',
        // Tests request several codes for the same number in quick succession.
        OTP_RESEND_COOLDOWN_SECONDS: '1',
        E2E_API_PORT: API_PORT,
      },
    },
    {
      // Tests the production bundle (and avoids clashing with a running dev server).
      command: `npx vite build --logLevel warn && npx vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
})
