/**
 * Registers the demo's webhook endpoint with SolvaPay and keeps its signing
 * secret in .data/webhook-secret (gitignored). The secret is shown only once,
 * at creation, so an endpoint whose secret was lost is replaced.
 *
 * The SDK has no webhook-endpoint methods yet, so this calls the API directly.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { config, DATA_DIR, WEBHOOK_SECRET_FILE } from './config'

const url = `${config.publicUrl}/webhooks/solvapay`
const headers = { Authorization: `Bearer ${config.secretKey}`, 'Content-Type': 'application/json' }
const events = [
  'invoice.created',
  'invoice.issued',
  'invoice.partially_paid',
  'invoice.paid',
  'invoice.cancelled',
]

type Endpoint = { id?: string; reference?: string; url: string; secret?: string }

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
  return (res.status === 204 ? undefined : await res.json()) as T
}

if (process.env.SOLVAPAY_WEBHOOK_SECRET?.trim()) {
  // The app verifies with that secret, so replacing the endpoint would make
  // every delivery fail. Clear the variable to let this script manage it.
  console.log(
    'SOLVAPAY_WEBHOOK_SECRET is set, so the endpoint it belongs to is kept. Unset it to register a new one.',
  )
  process.exit(0)
}

const listed = await api<Endpoint[] | { data: Endpoint[] }>('GET', '/v1/webhook_endpoints')
const existing = (Array.isArray(listed) ? listed : listed.data).filter(e => e.url === url)

if (existing.length && existsSync(WEBHOOK_SECRET_FILE)) {
  console.log(`Webhook endpoint already registered for ${url}.`)
  process.exit(0)
}
for (const old of existing) {
  await api('DELETE', `/v1/webhook_endpoints/${old.id ?? old.reference}`)
  console.log(`Removed an endpoint for ${url} whose secret was not kept.`)
}

const created = await api<Endpoint>('POST', '/v1/webhook_endpoints', {
  url,
  description: 'Headless invoicing demo',
  enabled_events: events,
})
if (!created.secret) throw new Error('The API returned no signing secret')
mkdirSync(DATA_DIR, { recursive: true })
writeFileSync(WEBHOOK_SECRET_FILE, created.secret, { mode: 0o600 })
console.log(
  `Registered ${created.reference ?? created.id} for ${url}. Its signing secret is in .data/.`,
)
