import 'dotenv/config'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Where `pnpm register-webhook` keeps the webhook signing secret. Gitignored. */
export const DATA_DIR = fileURLToPath(new URL('../.data/', import.meta.url))
export const WEBHOOK_SECRET_FILE = `${DATA_DIR}webhook-secret`

function required(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name}. See .env.example.`)
  return value
}

export const config = {
  secretKey: required('SOLVAPAY_SECRET_KEY'),
  apiBaseUrl: process.env.SOLVAPAY_API_BASE_URL?.trim() || 'http://localhost:3010',
  port: Number(process.env.PORT || 3092),
  publicUrl: (
    process.env.PUBLIC_URL?.trim() || `http://localhost:${process.env.PORT || 3092}`
  ).replace(/\/$/, ''),
}

/** The endpoint's signing secret: from the environment, or from the file `pnpm register-webhook` wrote. */
export function webhookSecret(): string {
  const fromEnv = process.env.SOLVAPAY_WEBHOOK_SECRET?.trim()
  if (fromEnv) return fromEnv
  if (existsSync(WEBHOOK_SECRET_FILE)) return readFileSync(WEBHOOK_SECRET_FILE, 'utf8').trim()
  throw new Error(
    'No webhook secret: run `pnpm register-webhook` first, or set SOLVAPAY_WEBHOOK_SECRET.',
  )
}
