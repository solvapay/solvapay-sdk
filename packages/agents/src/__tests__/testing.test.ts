import { describe, expect, it } from 'vitest'
import { FakeSolvaPayApi } from '../testing'

describe('FakeSolvaPayApi', () => {
  it('finds an account’s customer by principalRef, and returns the principal', async () => {
    const api = new FakeSolvaPayApi()

    const customer = await api.getCustomer({ principalRef: 'ppl_ABCDEFGHIJKLMNOP' })

    expect(customer).toMatchObject({
      customerRef: 'cus_TESTCUST',
      principalRef: 'ppl_ABCDEFGHIJKLMNOP',
    })
    expect(api.lookups).toEqual(['ppl_ABCDEFGHIJKLMNOP'])
  })

  it('does not find an account’s customer by externalRef, as SolvaPay does not', async () => {
    const api = new FakeSolvaPayApi()

    await expect(api.getCustomer({ externalRef: 'ppl_ABCDEFGHIJKLMNOP' })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('lets externalRef win over principalRef, as the real client does', async () => {
    const api = new FakeSolvaPayApi()

    await expect(
      api.getCustomer({ externalRef: 'user_1', principalRef: 'ppl_ABCDEFGHIJKLMNOP' }),
    ).rejects.toMatchObject({ status: 404 })
  })
})
