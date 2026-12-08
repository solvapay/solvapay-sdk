import http from 'node:http'
import { createSolvaPayClient, verifyWebhook } from '@solvapay/server'
import { config, webhookSecret } from './config'
import { StubBooks } from './books/stub-books'
import { StubBank } from './bank/stub-bank'
import { ProposedBankAttempts } from './bank/proposed-attempt'
import { MerchantApp } from './merchant/app'
import { accountPage, bankPage } from './merchant/pages'

const secret = webhookSecret()
const solvapay = createSolvaPayClient({ apiKey: config.secretKey, apiBaseUrl: config.apiBaseUrl })
const books = new StubBooks()
const bank = new StubBank(config.publicUrl)
// The stand-in for SolvaPay's part writes to the same log as the app.
const attempts = new ProposedBankAttempts(solvapay, bank, line =>
  app.note('SolvaPay', line.replace(/^SolvaPay \(proposed\): /, '(proposed) ')),
)
const app = new MerchantApp(solvapay, books, bank, attempts)

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    // Decode once at the end: a multi-byte character can be split across chunks,
    // and the webhook signature is over the exact bytes.
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function form(body: string, type: string | undefined): Record<string, string> {
  if (type?.includes('application/json')) return body ? JSON.parse(body) : {}
  return Object.fromEntries(new URLSearchParams(body))
}

const wantsJson = (req: http.IncomingMessage) =>
  Boolean(req.headers.accept?.includes('application/json'))

function send(
  res: http.ServerResponse,
  status: number,
  body: string,
  type = 'text/html; charset=utf-8',
) {
  res.writeHead(status, { 'Content-Type': type }).end(body)
}

function done(req: http.IncomingMessage, res: http.ServerResponse, json: unknown, location = '/') {
  if (wantsJson(req)) send(res, 200, JSON.stringify(json), 'application/json')
  else res.writeHead(303, { Location: location }).end()
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', config.publicUrl)
  const path = url.pathname
  try {
    if (req.method === 'POST' && path === '/webhooks/solvapay') {
      const body = await readBody(req)
      let event
      try {
        event = verifyWebhook({
          body,
          signature: String(req.headers['sv-signature'] ?? ''),
          secret,
        })
      } catch {
        return send(res, 401, 'invalid signature', 'text/plain')
      }
      // Answer at once; SolvaPay waits only a few seconds and doesn't retry.
      send(res, 200, 'ok', 'text/plain')
      await app.onWebhook(event)
      return
    }
    if (req.method === 'GET' && path === '/') return send(res, 200, accountPage(await app.state()))
    if (req.method === 'GET' && path === '/api/state')
      return send(res, 200, JSON.stringify(await app.state()), 'application/json')

    if (req.method === 'POST' && path === '/buy') {
      const { kronor } = form(await readBody(req), req.headers['content-type'])
      const ref = await app.buyCreditsByInvoice(Number(kronor || 1000))
      return done(req, res, { ref })
    }
    if (req.method === 'POST' && path === '/reconcile') {
      return done(req, res, await app.reconcile())
    }

    const invoiceAction = path.match(/^\/invoices\/([^/]+)\/(pay-by-bank|transfer|cancel)$/)
    if (req.method === 'POST' && invoiceAction) {
      const [, ref, action] = invoiceAction
      const input = form(await readBody(req), req.headers['content-type'])
      if (action === 'pay-by-bank') {
        const redirectUrl = await app.payByBank(ref, `${config.publicUrl}/`)
        return wantsJson(req)
          ? done(req, res, { redirectUrl })
          : res.writeHead(303, { Location: redirectUrl }).end()
      }
      if (action === 'transfer')
        await app.simulateTransfer(ref, input.amount ? Number(input.amount) : undefined)
      if (action === 'cancel') await app.cancel(ref)
      return done(req, res, { ok: true })
    }

    const bankPath = path.match(/^\/stub-bank\/authorize\/([^/]+)$/)
    if (bankPath) {
      const payment = bank.get(bankPath[1])
      if (!payment) return send(res, 404, 'No such bank payment', 'text/plain')
      if (req.method === 'GET') return send(res, 200, bankPage(payment))
      const { decision } = form(await readBody(req), req.headers['content-type'])
      const decided = bank.decide(payment.id, decision === 'approve')
      app.note(
        'Bank',
        decided.status === 'cancelled'
          ? `${decided.id} was withdrawn before the payer decided; nothing was paid`
          : `The payer ${decided.status === 'settled' ? 'approved' : 'rejected'} ${decided.id}`,
      )
      return done(req, res, { status: decided.status }, decided.returnUrl)
    }

    send(res, 404, 'Not found', 'text/plain')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    app.note('Merchant app', `Error: ${message}`)
    if (!res.headersSent) send(res, 500, JSON.stringify({ error: message }), 'application/json')
  }
})

await app.signIn()
server.listen(config.port, () => console.log(`Headless invoicing demo on ${config.publicUrl}`))
