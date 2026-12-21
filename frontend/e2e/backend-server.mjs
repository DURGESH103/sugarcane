// Starts an isolated Django API for the end-to-end tests:
// a fresh throwaway SQLite database, migrated and seeded with one demo user per role and demo farmers,
// SMS written to a file (so the farmer test can read its code), and its own cache prefix.
// Configuration arrives through environment variables set in playwright.config.ts.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'

const backendDir = path.resolve(import.meta.dirname, '..', '..', 'backend')
const python = process.env.E2E_PYTHON ?? path.join(backendDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

if (!existsSync(python)) {
  console.error(`[e2e] Python not found at ${python}. Create backend/.venv or set E2E_PYTHON.`)
  process.exit(1)
}

for (const file of [process.env.SQLITE_NAME, process.env.SMS_FILE_PATH, process.env.PRIVATE_MEDIA_DIR]) {
  if (file) rmSync(path.resolve(backendDir, file), { force: true, recursive: true })
}

function manage(...args) {
  const result = spawnSync(python, ['manage.py', ...args], { cwd: backendDir, stdio: 'inherit', env: process.env })
  if (result.status !== 0) {
    console.error(`[e2e] manage.py ${args.join(' ')} failed`)
    process.exit(result.status ?? 1)
  }
}

manage('migrate', '--noinput', '-v', '0')
manage('seed_demo_users')
manage('seed_demo_farmers') // demo villages, the demo farmer's record and two pending applications

const server = spawn(python, ['manage.py', 'runserver', `127.0.0.1:${process.env.E2E_API_PORT}`, '--noreload'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: process.env,
})
const stop = () => server.kill()
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
process.on('exit', stop)
server.on('exit', (code) => process.exit(code ?? 0))
