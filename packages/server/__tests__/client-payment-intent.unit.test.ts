import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createSolvaPayClient } from '../src/client'

const apiKey = 'sk_test_123'
const baseUrl = 'https://api.solvapay.com'

function mockIntent() {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify({ id: 'pi_1', clientSecret: 'cs', publishableKey: 'pk' }), {
      status: 200,
    }),
  )
}

function sent(fetchSpy: ReturnType<typeof mockIntent>) {
  const [url, options] = fetchSpy.mock.calls[0]
  return {
    url,
    body: JSON.parse(options!.body as string),
    headers: options!.headers as Record<string, string>,
  }
}

describe('createSolvaPayClient - createPaymentIntent', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('sends purpose, amount and description for a usage_billing intent', async () => {
    const fetchSpy = mockIntent()
    const client = createSolvaPayClient({ apiKey, apiBaseUrl: baseUrl })
    await client.createPaymentIntent!({
      customerRef: 'cus_1',
      purpose: 'usage_billing',
      amount: 1150000,
      currency: 'SEK',
      description: 'Invoice 1042',
      idempotencyKey: 'inv_abc:1150000',
    })

    const { url, body, headers } = sent(fetchSpy)
    expect(url).toBe(`${baseUrl}/v1/sdk/payment-intents`)
    expect(body).toEqual({
      customerRef: 'cus_1',
      purpose: 'usage_billing',
      amount: 1150000,
      currency: 'SEK',
      description: 'Invoice 1042',
    })
    expect(headers['Idempotency-Key']).toBe('inv_abc:1150000')
  })

  it('sends a plan intent as before: no purpose, amount or description', async () => {
    const fetchSpy = mockIntent()
    const client = createSolvaPayClient({ apiKey, apiBaseUrl: baseUrl })
    await client.createPaymentIntent!({
      customerRef: 'cus_1',
      productRef: 'prd_1',
      planRef: 'pln_1',
      currency: 'EUR',
    })

    const { body, headers } = sent(fetchSpy)
    expect(body).toEqual({
      customerRef: 'cus_1',
      productRef: 'prd_1',
      planRef: 'pln_1',
      currency: 'EUR',
    })
    expect(headers['Idempotency-Key']).toMatch(/^payment-pln_1-/)
  })

  it('passes pricingTier and autoRecharge through', async () => {
    const fetchSpy = mockIntent()
    const client = createSolvaPayClient({ apiKey, apiBaseUrl: baseUrl })
    const autoRecharge = { enabled: true, thresholdAmountMajor: 5, topupAmountMajor: 20 }
    await client.createPaymentIntent!({
      customerRef: 'cus_1',
      productRef: 'prd_1',
      planRef: 'pln_1',
      pricingTier: 'tier_2',
      autoRecharge,
    })

    expect(sent(fetchSpy).body).toMatchObject({ pricingTier: 'tier_2', autoRecharge })
  })

  it('names the default idempotency key after the purpose when there is no plan', async () => {
    const fetchSpy = mockIntent()
    const client = createSolvaPayClient({ apiKey, apiBaseUrl: baseUrl })
    await client.createPaymentIntent!({
      customerRef: 'cus_1',
      purpose: 'usage_billing',
      amount: 500,
      currency: 'USD',
    })

    expect(sent(fetchSpy).headers['Idempotency-Key']).toMatch(/^payment-usage_billing-/)
  })
})
