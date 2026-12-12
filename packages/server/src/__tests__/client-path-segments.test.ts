import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSolvaPayClient } from '../client'

/**
 * Every reference the API client puts into a path is one percent-encoded
 * segment, and `.`, `..` and empty values are refused before any request.
 * A reference used to be able to change which endpoint was called, with the
 * merchant's secret key.
 */

// Separators, a query and a fragment, but no `.` or `..` piece: sent encoded.
const AWKWARD = 'team/cus 1?x=1#y'

function stubFetch() {
  const seen: { method: string; path: string; search: string }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      seen.push({ method: init?.method ?? 'GET', path: url.pathname, search: url.search })
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    }),
  )
  return seen
}

const client = () =>
  createSolvaPayClient({ apiKey: 'sk_test', apiBaseUrl: 'https://api.example.com' })

// Each call puts one hostile reference into the path.
const calls: [string, (ref: string) => Promise<unknown>, string][] = [
  ['updateCustomer', ref => client().updateCustomer!(ref, {}), '/v1/sdk/customers/{}'],
  ['getProduct', ref => client().getProduct!(ref), '/v1/sdk/products/{}'],
  [
    'configureMcpPlans',
    ref => client().configureMcpPlans!(ref, { plans: [] } as never),
    '/v1/sdk/products/{}/mcp/plans',
  ],
  ['deleteProduct', ref => client().deleteProduct!(ref), '/v1/sdk/products/{}'],
  ['cloneProduct', ref => client().cloneProduct!(ref), '/v1/sdk/products/{}/clone'],
  ['listPlans', ref => client().listPlans!(ref), '/v1/sdk/products/{}/plans'],
  [
    'createPlan',
    ref => client().createPlan!({ productRef: ref } as never),
    '/v1/sdk/products/{}/plans',
  ],
  [
    'updatePlan',
    ref => client().updatePlan!('prd_1', ref, {} as never),
    '/v1/sdk/products/prd_1/plans/{}',
  ],
  ['deletePlan', ref => client().deletePlan!('prd_1', ref), '/v1/sdk/products/prd_1/plans/{}'],
  [
    'processPaymentIntent',
    ref =>
      client().processPaymentIntent!({
        paymentIntentId: ref,
        productRef: 'prd_1',
        customerRef: 'cus_1',
      }),
    '/v1/sdk/payment-intents/{}/process',
  ],
  [
    'attachBusinessDetails',
    ref => client().attachBusinessDetails!({ paymentIntentId: ref } as never),
    '/v1/sdk/payment-intents/{}/business-details',
  ],
  ['getPurchase', ref => client().getPurchase!({ purchaseRef: ref }), '/v1/sdk/purchases/{}'],
  [
    'getCustomerBalance',
    ref => client().getCustomerBalance!({ customerRef: ref }),
    '/v1/sdk/customers/{}/balance',
  ],
]

describe('API client path references', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(calls)(
    '%s keeps the reference inside its own path segment',
    async (_name, run, template) => {
      const seen = stubFetch()
      await run(AWKWARD).catch(() => undefined)
      expect(seen).toHaveLength(1)
      expect(seen[0].path).toBe(template.replace('{}', encodeURIComponent(AWKWARD)))
      expect(seen[0].search).toBe('')
    },
  )

  it.each(calls)(
    '%s refuses empty references and any "." or ".." piece before sending',
    async (_name, run) => {
      const seen = stubFetch()
      for (const ref of [
        '.',
        '..',
        '',
        '../../customers/cus_victim?x=1',
        'a/../b',
        'a\\..\\b',
        'x/.',
        // An upstream that decodes the path once reads these as `.` or `..`.
        '%2e',
        '%2e%2e',
        '%2E%2e/customers/cus_victim',
        '.%2e',
        'a/%2e./b',
        '..;x',
        '.\t.',
        'a/%2e\n%2e/b',
        // After one decode, `?` and `#` end the path, leaving `..` as a step.
        '..?x',
        '..#x',
        '%2e%2e?x=1',
        // A lone surrogate can't be percent-encoded.
        '\ud800',
        'a\udc00b',
      ]) {
        await expect(run(ref)).rejects.toMatchObject({
          name: 'SolvaPayError',
          code: 'invalid_argument',
        })
      }
      expect(seen).toHaveLength(0)
    },
  )
})
