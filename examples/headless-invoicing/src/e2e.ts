/**
 * Drives the running demo (`pnpm dev`) through every path and checks what
 * SolvaPay, the books and the credit balance say after each step.
 *
 *   A: pay by bank through SolvaPay (proposed), approved → paid, credits given
 *   B: two bank transfers the books match → partially paid, then paid; the same
 *      transfer reported twice is recorded once, and with another amount refused
 *   C: pay by bank rejected → still open; a second Pay by bank reuses the
 *      first attempt; cancelling withdraws it → no credits
 */
import { createSolvaPayClient } from '@solvapay/server'
import { config } from './config'
import type { MerchantApp } from './merchant/app'

type State = Awaited<ReturnType<MerchantApp['state']>>
const base = config.publicUrl
const solvapay = createSolvaPayClient({ apiKey: config.secretKey, apiBaseUrl: config.apiBaseUrl })

let failures = 0
function check(ok: unknown, what: string, detail?: unknown) {
  console.log(
    `${ok ? 'OK  ' : 'FAIL'} ${what}${!ok && detail !== undefined ? ` ${JSON.stringify(detail)}` : ''}`,
  )
  if (!ok) failures++
}

async function post<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`POST ${path}: ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

const state = async (): Promise<State> =>
  (await fetch(`${base}/api/state`)).json() as Promise<State>
const row = (s: State, ref: string) => s.invoices.find(i => i.invoice.ref === ref)!

async function until(what: string, test: (s: State) => boolean, ms = 15_000): Promise<State> {
  const end = Date.now() + ms
  for (;;) {
    const s = await state()
    if (test(s)) return s
    if (Date.now() > end) {
      check(false, `timed out waiting until ${what}`)
      return s
    }
    await new Promise(r => setTimeout(r, 300))
  }
}

async function payByBank(ref: string, approve: boolean) {
  const { redirectUrl } = await post<{ redirectUrl: string }>(`/invoices/${ref}/pay-by-bank`)
  check(
    redirectUrl.startsWith(`${base}/stub-bank/authorize/`),
    `${ref}: the payer is sent to the bank`,
  )
  await post(new URL(redirectUrl).pathname, { decision: approve ? 'approve' : 'reject' })
}

const start = await state()
const credits0 = start.balance?.credits ?? 0
console.log(`Customer ${start.customer.customerRef}, ${credits0} credits to start\n`)

// A: pay by bank, approved
const { ref: a } = await post<{ ref: string }>('/buy', { kronor: 1000 })
let s = await until(`${a} has its number from the books`, s => Boolean(row(s, a)?.invoice.number))
check(row(s, a).invoice.origin === 'api', `${a}: created through the API (origin api)`)
check(
  row(s, a).invoice.amountDue === 125_000,
  `${a}: 1 000 kr + 25% VAT = 1 250 kr`,
  row(s, a).invoice.amountDue,
)
check(
  s.books.some(b => b.solvapayRef === a && b.number === row(s, a).invoice.number),
  `${a}: the books hold it under the same number`,
)
check(
  s.log.some(l => l.text.includes(`invoice.issued for ${a}`)),
  `${a}: SolvaPay sent invoice.issued`,
)

await payByBank(a, true)
s = await until(
  `${a} is paid and its credits given`,
  s => row(s, a)?.invoice.status === 'paid' && row(s, a).order.creditsGiven,
)
const paidA = row(s, a).invoice.payments[0]
check(
  paidA?.method === 'bank_payment' && paidA.amount === 125_000,
  `${a}: one bank payment for the full amount`,
  paidA,
)
check(
  s.books.find(b => b.solvapayRef === a)?.payments.some(p => p.seenBy === 'solvapay'),
  `${a}: the books booked the payment SolvaPay reported`,
)
const creditsA = s.balance?.credits ?? 0
check(creditsA - credits0 === 100_000 * 100, `${a}: credits for 1 000 kr given on invoice.paid`, {
  before: credits0,
  after: creditsA,
})

// B: two transfers, matched by the books and reported by the merchant
const { ref: b } = await post<{ ref: string }>('/buy', { kronor: 500 })
await until(`${b} has its number`, s => Boolean(row(s, b)?.invoice.number))
await post(`/invoices/${b}/transfer`, { amount: 25_000 })
s = await until(`${b} is partially paid`, s => row(s, b)?.invoice.status === 'partially_paid')
check(
  row(s, b).invoice.amountRemaining === 37_500,
  `${b}: 375 kr left after a 250 kr transfer`,
  row(s, b).invoice.amountRemaining,
)
check(!row(s, b).order.creditsGiven, `${b}: no credits while partly paid`)

// Reporting the same transfer again is a retry: it records nothing new.
const evidence = row(s, b).invoice.payments[0]?.evidence?.ref ?? 'missing'
const report = (amount: number) =>
  solvapay.recordInvoicePayment!({
    ref: b,
    amount,
    method: 'bank_transfer',
    paidAt: new Date().toISOString(),
    evidence: { ref: evidence },
  })
await report(25_000)
const afterRetry = await solvapay.getInvoice!({ ref: b })
check(
  afterRetry.payments.length === 1 && afterRetry.amountPaid === 25_000,
  `${b}: the same transfer reported twice is recorded once`,
  afterRetry.amountPaid,
)
// The same evidence with another amount is refused.
const clash = await report(30_000).then(
  () => null,
  (e: Error & { status?: number }) => e,
)
check(
  clash?.status === 409 && /invoice_payment_evidence_reused/.test(clash.message),
  `${b}: the same evidence with another amount is refused`,
  clash?.message,
)

await post(`/invoices/${b}/transfer`)
s = await until(
  `${b} is paid and its credits given`,
  s => row(s, b)?.invoice.status === 'paid' && row(s, b).order.creditsGiven,
)
check(row(s, b).invoice.payments.length === 2, `${b}: two payments on SolvaPay`)
check(
  s.books.find(x => x.solvapayRef === b)?.payments.length === 2,
  `${b}: two payments in the books, none booked twice`,
)

// C: a rejected bank payment, then a cancel
const { ref: c } = await post<{ ref: string }>('/buy', { kronor: 2500 })
await until(`${c} has its number`, s => Boolean(row(s, c)?.invoice.number))
await payByBank(c, false)
s = await until(`the rejection for ${c} is reported`, s =>
  s.log.some(l => l.text.includes(`for ${c} was rejected`)),
)
check(
  row(s, c).invoice.status === 'open' && row(s, c).invoice.payments.length === 0,
  `${c}: still open, nothing paid`,
)
// A second click on Pay by bank sends the payer back to the attempt they started.
const first = await post<{ redirectUrl: string }>(`/invoices/${c}/pay-by-bank`)
const again = await post<{ redirectUrl: string }>(`/invoices/${c}/pay-by-bank`)
check(
  first.redirectUrl === again.redirectUrl,
  `${c}: a second Pay by bank reuses the waiting attempt`,
)
await post(`/invoices/${c}/cancel`)
// The payer approves after the cancel: the bank payment was withdrawn, so nothing moves.
const late = await post<{ status: string }>(new URL(first.redirectUrl).pathname, {
  decision: 'approve',
})
check(late.status === 'cancelled', `${c}: cancelling withdrew the waiting bank payment`, late)
s = await until(
  `${c} is cancelled`,
  s =>
    row(s, c)?.invoice.status === 'cancelled' &&
    Boolean(s.books.find(x => x.solvapayRef === c)?.cancelled),
)
check(!row(s, c).order.creditsGiven, `${c}: no credits for a cancelled invoice`)

// The webhook endpoint refuses an unsigned call.
const forged = await fetch(`${base}/webhooks/solvapay`, {
  method: 'POST',
  body: JSON.stringify({ type: 'invoice.paid' }),
})
check(forged.status === 401, 'a webhook without a valid signature is refused', forged.status)

// Reconcile may book open invoices earlier runs left on the account; every
// paid invoice from this run already has its credits.
const reconciled = await post<{ booked: number; credited: number }>('/reconcile')
check(reconciled.credited === 0, 'reconcile finds no paid invoice without credits', reconciled)

const end = await state()
check(
  (end.balance?.credits ?? 0) - credits0 === 150_000 * 100,
  'credits for 1 000 kr + 500 kr in total',
  end.balance?.credits,
)
console.log(failures ? `\n${failures} failed` : '\nAll checks passed.')
process.exit(failures ? 1 : 0)
