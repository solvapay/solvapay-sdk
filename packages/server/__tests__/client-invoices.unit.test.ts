import { describe, it, expect, expectTypeOf, vi, beforeEach } from 'vitest'
import { createSolvaPayClient } from '../src/client'
import type {
  CreateInvoiceRequest,
  SdkInvoice,
  SdkInvoicePayment,
  SolvaPayClient,
  WebhookEventForType,
} from '../src/types'

const apiKey = 'sk_test_123'
const baseUrl = 'https://api.solvapay.com'

/** Answers the next call with `body`, and returns what was sent. */
function answer(body: unknown, status = 200) {
  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
  return () => {
    const [url, options] = spy.mock.calls[0]
    return {
      url: url as string,
      method: options!.method,
      headers: options!.headers as Record<string, string>,
      body: options!.body === undefined ? undefined : JSON.parse(options!.body as string),
    }
  }
}

const client = () => createSolvaPayClient({ apiKey, apiBaseUrl: baseUrl })

const invoice: CreateInvoiceRequest = {
  origin: 'books',
  externalRef: 'books-1042',
  number: '1042',
  issueDate: '2026-12-07',
  terms: 30,
  currency: 'SEK',
  amountDue: 125000,
  reference: { scheme: 'none' },
  payer: { name: 'Acme AB', country: 'SE' },
}

describe('createSolvaPayClient - invoices', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('creates an invoice', async () => {
    const sent = answer({ ref: 'inv_1' }, 201)
    await client().createInvoice!(invoice)

    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices`])
    expect(headers.Authorization).toBe(`Bearer ${apiKey}`)
    expect(headers['Idempotency-Key']).toBeUndefined()
    expect(body).toEqual(invoice)
  })

  it("sends the idempotency key of an invoice from the merchant's own app as a header", async () => {
    const sent = answer({ ref: 'inv_2' }, 201)
    await client().createInvoice!({
      ...invoice,
      origin: 'api',
      externalRef: undefined,
      customerRef: 'cus_1',
      idempotencyKey: 'order-7',
    })

    const { headers, body } = sent()
    expect(headers['Idempotency-Key']).toBe('order-7')
    expect(body).toMatchObject({ origin: 'api', customerRef: 'cus_1' })
    expect(body).not.toHaveProperty('idempotencyKey')
  })

  it('lists invoices, sending only the filters that were given', async () => {
    let sent = answer({ invoices: [], total: 0, limit: 50, offset: 0 })
    await client().listInvoices!({ status: 'open', externalRef: 'books-1042', overdue: false })
    expect(sent().url).toBe(`${baseUrl}/v1/sdk/invoices?status=open&externalRef=books-1042`)

    vi.restoreAllMocks()
    sent = answer({ invoices: [], total: 0, limit: 50, offset: 0 })
    await client().listInvoices!()
    expect(sent().url).toBe(`${baseUrl}/v1/sdk/invoices`)
  })

  it("lists a customer's overdue invoices", async () => {
    const sent = answer({ invoices: [], total: 0, limit: 50, offset: 0 })
    await client().listInvoices!({ customerRef: 'cus_1', overdue: true })

    expect(sent().url).toBe(`${baseUrl}/v1/sdk/invoices?customerRef=cus_1&overdue=true`)
  })

  it('records a payment on the invoice', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, payment: {}, recorded: true })
    const payment = {
      amount: 125000,
      method: 'bank_transfer' as const,
      paidAt: '2026-12-08',
      evidence: { ref: 'bank-9' },
    }
    const result = await client().recordInvoicePayment!({ ref: 'inv_1', ...payment })

    expect(result.recorded).toBe(true)
    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices/inv_1/payments`])
    expect(headers['Idempotency-Key']).toBeUndefined()
    expect(body).toEqual(payment)
  })

  it('records a payment without evidence under an idempotency key', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, payment: {}, recorded: true })
    const payment = { amount: 5000, method: 'other' as const, paidAt: '2026-12-08' }
    await client().recordInvoicePayment!({ ref: 'inv_1', idempotencyKey: 'pay-1', ...payment })

    const { headers, body } = sent()
    expect(headers['Idempotency-Key']).toBe('pay-1')
    expect(body).toEqual(payment)
  })

  it('reverses a payment, encoding both references', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, payment: {}, reversed: true })
    const result = await client().reverseInvoicePayment!({
      ref: 'inv/1',
      paymentRef: 'pay/1',
      reason: 'entered_in_error',
      note: 'Wrong amount',
    })

    expect(result.reversed).toBe(true)
    const { url, method, body } = sent()
    expect([method, url]).toEqual([
      'POST',
      `${baseUrl}/v1/sdk/invoices/inv%2F1/payments/pay%2F1/reverse`,
    ])
    expect(body).toEqual({ reason: 'entered_in_error', note: 'Wrong amount' })
  })

  it('starts a bank payment and reads how it stands', async () => {
    let sent = answer({ ref: 'iva_1', status: 'awaiting_payer' }, 201)
    const attempt = await client().createInvoiceAttempt!({
      ref: 'inv_1',
      method: 'bank_payment',
      returnUrl: 'https://shop.example/invoices/1',
    })
    expect(attempt.status).toBe('awaiting_payer')
    expect(sent()).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/v1/sdk/invoices/inv_1/attempts`,
      body: { method: 'bank_payment', returnUrl: 'https://shop.example/invoices/1' },
    })
    expect(sent().body).not.toHaveProperty('ref')

    vi.restoreAllMocks()
    sent = answer({ ref: 'iva_1', status: 'succeeded' })
    await client().getInvoiceAttempt!({ ref: 'inv_1', attemptRef: 'iva_1' })
    expect(sent()).toMatchObject({
      method: 'GET',
      url: `${baseUrl}/v1/sdk/invoices/inv_1/attempts/iva_1`,
      body: undefined,
    })
  })

  it('reserves a reminder under an idempotency key', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, reminder: { status: 'reserved' } })
    const { reminder } = await client().createInvoiceReminder!({
      ref: 'inv_1',
      idempotencyKey: 'inv_1-first',
      level: 'friendly',
      channel: 'email',
    })

    expect(reminder.status).toBe('reserved')
    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices/inv_1/reminders`])
    expect(headers['Idempotency-Key']).toBe('inv_1-first')
    expect(body).toEqual({ level: 'friendly', channel: 'email' })
  })

  it('marks a reminder as sent, with a body even when there is nothing to add', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, reminder: { status: 'sent' } })
    await client().markInvoiceReminderSent!({ ref: 'inv_1', reminderRef: 'rem_1' })

    expect(sent()).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/v1/sdk/invoices/inv_1/reminders/rem_1/sent`,
    })
    expect(sent().body).toEqual({})
  })

  it('puts reminders on hold', async () => {
    const sent = answer({ ref: 'inv_1' })
    await client().pauseInvoiceChasing!({
      ref: 'inv_1',
      reason: 'promised_to_pay',
      until: '2027-01-15',
    })

    expect(sent()).toMatchObject({
      method: 'POST',
      url: `${baseUrl}/v1/sdk/invoices/inv_1/pause-chasing`,
    })
    expect(sent().body).toEqual({ reason: 'promised_to_pay', until: '2027-01-15' })
  })

  it('reports the number the books gave an invoice', async () => {
    const sent = answer({ ref: 'inv_2' })
    await client().markInvoiceIssued!({ ref: 'inv_2', externalRef: 'books-1043', number: '1043' })

    const { url, body } = sent()
    expect(url).toBe(`${baseUrl}/v1/sdk/invoices/inv_2/issued`)
    expect(body).toEqual({ externalRef: 'books-1043', number: '1043' })
  })

  it.each<[string, (c: SolvaPayClient) => Promise<unknown>, string, string]>([
    ['getInvoice', c => c.getInvoice!({ ref: 'inv_1' }), 'GET', ''],
    ['markInvoiceViewed', c => c.markInvoiceViewed!({ ref: 'inv_1' }), 'POST', '/viewed'],
    ['cancelInvoice', c => c.cancelInvoice!({ ref: 'inv_1' }), 'POST', '/cancel'],
    [
      'resumeInvoiceChasing',
      c => c.resumeInvoiceChasing!({ ref: 'inv_1' }),
      'POST',
      '/resume-chasing',
    ],
    [
      'releaseInvoiceReminder',
      c => c.releaseInvoiceReminder!({ ref: 'inv_1', reminderRef: 'rem_1' }),
      'POST',
      '/reminders/rem_1/release',
    ],
  ])('%s sends no body', async (_name, call, method, path) => {
    const sent = answer({ ref: 'inv_1' })
    await call(client())

    expect(sent()).toMatchObject({ method, url: `${baseUrl}/v1/sdk/invoices/inv_1${path}` })
    expect(sent().body).toBeUndefined()
  })

  it('keeps the API error code on a conflict', async () => {
    answer({ code: 'invoice_chasing_paused', message: 'Chasing invoice inv_1 is paused' }, 409)

    await expect(
      client().createInvoiceReminder!({
        ref: 'inv_1',
        idempotencyKey: 'inv_1-second',
        level: 'firm',
        channel: 'email',
      }),
    ).rejects.toMatchObject({
      name: 'SolvaPayError',
      status: 409,
      code: 'invoice_chasing_paused',
      message: expect.stringContaining('Create invoice reminder failed (409)'),
    })
  })
})

describe('invoice webhook types', () => {
  it('carry the invoice, and the payment when a payment changed it', () => {
    expectTypeOf<
      WebhookEventForType<'invoice.overdue'>['data']['object']
    >().toEqualTypeOf<SdkInvoice>()
    expectTypeOf<WebhookEventForType<'invoice.overpaid'>['data']['payment']>().toEqualTypeOf<
      SdkInvoicePayment | undefined
    >()
    expectTypeOf<
      WebhookEventForType<'invoice.payment_reversed'>['data']['payment']
    >().toEqualTypeOf<SdkInvoicePayment>()
  })
})
