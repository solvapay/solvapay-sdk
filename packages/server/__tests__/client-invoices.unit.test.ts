import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createSolvaPayClient } from '../src/client'
import type { CreateInvoiceRequest } from '../src/types'

const apiKey = 'sk_test_123'
const baseUrl = 'https://api.solvapay.com'
const MERCHANT = 'X-SolvaPay-Merchant'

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
  externalRef: 'fortnox-1042',
  number: '1042',
  issueDate: '2026-12-07',
  terms: 30,
  currency: 'SEK',
  amountDue: 125000,
  reference: { scheme: 'none' },
  payer: { name: 'Acme AB', country: 'SE' },
}

describe('createSolvaPayClient - managed merchants', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('creates a managed merchant without the merchant header', async () => {
    const sent = answer({ ref: 'prov_M1' }, 201)
    const merchant = await client().createManagedMerchant!({
      externalRef: 'biz-1',
      name: 'Exempel AB',
      country: 'SE',
    })

    expect(merchant).toEqual({ ref: 'prov_M1' })
    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/merchants`])
    expect(body).toEqual({ externalRef: 'biz-1', name: 'Exempel AB', country: 'SE' })
    expect(headers[MERCHANT]).toBeUndefined()
    expect(headers.Authorization).toBe(`Bearer ${apiKey}`)
  })

  it('lists managed merchants by externalRef, leaving out what was not given', async () => {
    const sent = answer({ merchants: [], total: 0, limit: 50, offset: 0 })
    await client().listManagedMerchants!({ externalRef: 'biz 1', limit: 10 })

    expect(sent().url).toBe(`${baseUrl}/v1/sdk/merchants?externalRef=biz+1&limit=10`)
  })

  it('lists with no query string when there is nothing to filter by', async () => {
    const sent = answer({ merchants: [], total: 0, limit: 50, offset: 0 })
    await client().listManagedMerchants!()

    expect(sent().url).toBe(`${baseUrl}/v1/sdk/merchants`)
  })

  it('gets a managed merchant by its encoded ref', async () => {
    const sent = answer({ ref: 'prov_M1' })
    await client().getManagedMerchant!({ ref: 'prov_M1/x' })

    expect(sent()).toMatchObject({ method: 'GET', url: `${baseUrl}/v1/sdk/merchants/prov_M1%2Fx` })
  })

  it('sets the payee of a managed merchant, naming it in the header only', async () => {
    const sent = answer({ ref: 'prov_M1' })
    await client().setMerchantPayee!({
      merchant: 'prov_M1',
      name: 'Exempel AB',
      accounts: [{ scheme: 'se_bankgiro', value: '5050-1055' }],
    })

    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['PUT', `${baseUrl}/v1/sdk/merchant/payee`])
    expect(headers[MERCHANT]).toBe('prov_M1')
    expect(body).toEqual({
      name: 'Exempel AB',
      accounts: [{ scheme: 'se_bankgiro', value: '5050-1055' }],
    })
  })

  it("gets the key's own merchant, or a managed one when named", async () => {
    let sent = answer({ displayName: 'Chaser' })
    await client().getMerchant!()
    expect(sent().headers[MERCHANT]).toBeUndefined()

    vi.restoreAllMocks()
    sent = answer({ displayName: 'Exempel AB' })
    await client().getMerchant!({ merchant: 'prov_M1' })
    expect(sent().headers[MERCHANT]).toBe('prov_M1')
  })

  it('keeps the API error code, such as merchant_not_found', async () => {
    answer({ code: 'merchant_not_found', message: 'Merchant prov_X not found' }, 404)

    await expect(client().getInvoice!({ ref: 'inv_1', merchant: 'prov_X' })).rejects.toMatchObject({
      name: 'SolvaPayError',
      status: 404,
      code: 'merchant_not_found',
    })
  })
})

describe('createSolvaPayClient - invoices', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('creates an invoice for a managed merchant', async () => {
    const sent = answer({ ref: 'inv_1' }, 201)
    await client().createInvoice!({ ...invoice, merchant: 'prov_M1' })

    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices`])
    expect(headers[MERCHANT]).toBe('prov_M1')
    expect(headers['Idempotency-Key']).toBeUndefined()
    expect(body).toEqual(invoice)
  })

  it("sends a checkout invoice's idempotency key as a header, not in the body", async () => {
    const sent = answer({ ref: 'inv_2' }, 201)
    await client().createInvoice!({
      ...invoice,
      origin: 'checkout',
      externalRef: undefined,
      idempotencyKey: 'order-7',
    })

    const { headers, body } = sent()
    expect(headers['Idempotency-Key']).toBe('order-7')
    expect(headers[MERCHANT]).toBeUndefined()
    expect(body).not.toHaveProperty('idempotencyKey')
    expect(body).not.toHaveProperty('merchant')
  })

  it('lists invoices with filters as query and the merchant as a header', async () => {
    const sent = answer({ invoices: [], total: 0, limit: 50, offset: 0 })
    await client().listInvoices!({
      status: 'open',
      externalRef: 'fortnox-1042',
      merchant: 'prov_M1',
    })

    const { url, headers } = sent()
    expect(url).toBe(`${baseUrl}/v1/sdk/invoices?status=open&externalRef=fortnox-1042`)
    expect(headers[MERCHANT]).toBe('prov_M1')
  })

  it('records a payment on the invoice', async () => {
    const sent = answer({ invoice: { ref: 'inv_1' }, payment: {}, recorded: true })
    const payment = {
      amount: 125000,
      method: 'bank_transfer' as const,
      paidAt: '2026-12-08',
      evidence: { ref: 'bank-9' },
    }
    const result = await client().recordInvoicePayment!({
      ref: 'inv_1',
      merchant: 'prov_M1',
      ...payment,
    })

    expect(result.recorded).toBe(true)
    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices/inv_1/payments`])
    expect(headers[MERCHANT]).toBe('prov_M1')
    expect(body).toEqual(payment)
  })

  it('reports the number the books gave a checkout invoice', async () => {
    const sent = answer({ ref: 'inv_2' })
    await client().markInvoiceIssued!({ ref: 'inv_2', externalRef: 'fortnox-1043', number: '1043' })

    const { url, body } = sent()
    expect(url).toBe(`${baseUrl}/v1/sdk/invoices/inv_2/issued`)
    expect(body).toEqual({ externalRef: 'fortnox-1043', number: '1043' })
  })

  it('gets, marks viewed and cancels without a body', async () => {
    for (const [call, path, method] of [
      [(c: ReturnType<typeof client>) => c.getInvoice!({ ref: 'inv_1' }), '', 'GET'],
      [(c: ReturnType<typeof client>) => c.markInvoiceViewed!({ ref: 'inv_1' }), '/viewed', 'POST'],
      [(c: ReturnType<typeof client>) => c.cancelInvoice!({ ref: 'inv_1' }), '/cancel', 'POST'],
    ] as const) {
      vi.restoreAllMocks()
      const sent = answer({ ref: 'inv_1' })
      await call(client())
      expect(sent()).toMatchObject({ method, url: `${baseUrl}/v1/sdk/invoices/inv_1${path}` })
      expect(sent().body).toBeUndefined()
    }
  })

  it('keeps the API error code on a conflict', async () => {
    answer({ code: 'invoice_paid', message: 'Invoice inv_1 is paid' }, 409)

    await expect(client().cancelInvoice!({ ref: 'inv_1' })).rejects.toMatchObject({
      status: 409,
      code: 'invoice_paid',
      message: expect.stringContaining('Cancel invoice failed (409)'),
    })
  })
})

describe('createSolvaPayClient - invoice attempts', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('starts a bank payment, naming a managed merchant in the header only', async () => {
    const attempt = {
      ref: 'att_1',
      invoiceRef: 'inv_1',
      method: 'bank_payment',
      status: 'awaiting_payer',
      amount: 125000,
      currency: 'SEK',
      redirectUrl: 'https://bank.example/pay/1',
      returnUrl: 'https://merchant.example/back',
      expiresAt: '2026-12-08T12:30:00.000Z',
      createdAt: '2026-12-08T12:00:00.000Z',
      updatedAt: '2026-12-08T12:00:00.000Z',
    }
    const sent = answer(attempt, 201)

    const result = await client().createInvoiceAttempt!({
      ref: 'inv_1',
      merchant: 'prov_M1',
      method: 'bank_payment',
      returnUrl: 'https://merchant.example/back',
    })

    expect(result).toEqual(attempt)
    const { url, method, headers, body } = sent()
    expect([method, url]).toEqual(['POST', `${baseUrl}/v1/sdk/invoices/inv_1/attempts`])
    expect(body).toEqual({ method: 'bank_payment', returnUrl: 'https://merchant.example/back' })
    expect(headers[MERCHANT]).toBe('prov_M1')
  })

  it('gets an attempt by its encoded refs, without a body', async () => {
    const sent = answer({ ref: 'att_1', status: 'succeeded', paymentRef: 'pay_1' })

    const attempt = await client().getInvoiceAttempt!({ ref: 'inv_1', attemptRef: 'att/1' })

    expect(attempt).toMatchObject({ status: 'succeeded', paymentRef: 'pay_1' })
    expect(sent()).toMatchObject({
      method: 'GET',
      url: `${baseUrl}/v1/sdk/invoices/inv_1/attempts/att%2F1`,
      body: undefined,
    })
  })

  it('keeps the API error code when bank payments are not available', async () => {
    answer({ code: 'bank_payment_unavailable', message: 'Bank payments are not available' }, 409)

    await expect(
      client().createInvoiceAttempt!({
        ref: 'inv_1',
        method: 'bank_payment',
        returnUrl: 'https://merchant.example/back',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'bank_payment_unavailable' })
  })
})
