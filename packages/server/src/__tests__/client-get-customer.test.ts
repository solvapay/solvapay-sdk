import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSolvaPayClient } from '../client'
import { createSolvaPay } from '../factory'

function stubFetch(body: unknown, status = 200) {
  const seen: URL[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      seen.push(new URL(String(input)))
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    }),
  )
  return seen
}

const client = () =>
  createSolvaPayClient({ apiKey: 'sk_test', apiBaseUrl: 'https://api.example.com' })

afterEach(() => vi.unstubAllGlobals())

describe('getCustomer by principalRef', () => {
  it('looks the customer up by the principal and returns it', async () => {
    const seen = stubFetch({
      reference: 'cus_ACCOUNT',
      email: 'ppl_aaa@agents.solvapay.com',
      principalRef: 'ppl_3J5DQOPECSRULKFW',
      purchases: [],
    })

    const customer = await client().getCustomer({ principalRef: 'ppl_3J5DQOPECSRULKFW' })

    expect(seen).toHaveLength(1)
    expect(seen[0].pathname).toBe('/v1/sdk/customers')
    expect(seen[0].searchParams.get('principalRef')).toBe('ppl_3J5DQOPECSRULKFW')
    expect([...seen[0].searchParams.keys()]).toEqual(['principalRef'])
    expect(customer).toMatchObject({
      customerRef: 'cus_ACCOUNT',
      principalRef: 'ppl_3J5DQOPECSRULKFW',
    })
  })

  it('names the principal when no customer comes back', async () => {
    stubFetch([])

    await expect(client().getCustomer({ principalRef: 'ppl_NOBODY' })).rejects.toThrow(
      'No customer found with principalRef: ppl_NOBODY',
    )
  })

  it('names the email, not the externalRef, when a lookup by email finds nobody', async () => {
    stubFetch([])

    await expect(client().getCustomer({ email: 'ada@example.com' })).rejects.toThrow(
      'No customer found with email: ada@example.com',
    )
  })

  it('asks for one of the four keys', async () => {
    stubFetch({})

    await expect(client().getCustomer({})).rejects.toThrow(
      'One of customerRef, externalRef, principalRef, or email must be provided',
    )
  })
})

describe('createSolvaPay().getCustomer by principalRef', () => {
  it('passes the principal through to the API client', async () => {
    const seen = stubFetch({ reference: 'cus_ACCOUNT', principalRef: 'ppl_3J5DQOPECSRULKFW' })
    const solvaPay = createSolvaPay({ apiClient: client() })

    const customer = await solvaPay.getCustomer({ principalRef: 'ppl_3J5DQOPECSRULKFW' })

    expect(seen[0].searchParams.get('principalRef')).toBe('ppl_3J5DQOPECSRULKFW')
    expect(customer).toMatchObject({ customerRef: 'cus_ACCOUNT' })
  })
})
