import { describe, it, expect, vi, afterEach } from 'vitest'
import { SolvaPayError } from '@solvapay/core'
import { createSolvaPay } from '../src'
import { acceptedName, madeUpEmail } from '../src/customer-details'
import type { SolvaPayClient } from '../src/types'

type Stored = { customerRef: string; email: string; externalRef?: string; name?: string }

/** A client that keeps emails unique, as the API does, and fails like the real client. */
function makeClient(seed: Stored[] = []) {
  const customers = new Map(seed.map(c => [c.customerRef, { ...c }]))
  const created: Array<Record<string, unknown>> = []
  const notFound = () => new SolvaPayError('Get customer failed (404): not found', { status: 404 })
  const find = (match: (c: Stored) => boolean) => [...customers.values()].find(match)

  const client = {
    async checkLimits() {
      return { withinLimits: true, remaining: 100 }
    },
    async trackUsage() {},
    async getCustomer(params: { externalRef?: string; email?: string }) {
      const c = params.externalRef
        ? find(x => x.externalRef === params.externalRef)
        : find(x => x.email === params.email)
      if (!c) throw notFound()
      return { ...c, purchases: [] }
    },
    async createCustomer(params: Record<string, unknown>) {
      created.push(params)
      if (find(x => x.email === params.email)) {
        throw new SolvaPayError(
          `Create customer failed (409): Customer with identifier email ${String(params.email)} already exists`,
          { status: 409, code: 'conflict' },
        )
      }
      const customerRef = `cus_${customers.size + 1}`
      customers.set(customerRef, {
        customerRef,
        email: String(params.email),
        externalRef: params.externalRef as string | undefined,
        name: params.name as string | undefined,
      })
      return { customerRef }
    },
    async updateCustomer(customerRef: string, params: Record<string, unknown>) {
      Object.assign(customers.get(customerRef)!, params)
      return { customerRef }
    },
  } as unknown as SolvaPayClient

  return { client, customers, created }
}

afterEach(() => vi.restoreAllMocks())

describe('madeUpEmail', () => {
  it('is the first 32 hex characters of the id’s sha256, the same every time', async () => {
    expect(await madeUpEmail('auth0|6b20')).toBe(
      'user-94c507363dda587067b7ed0c58ade8dd@auto-created.local',
    )
    expect(await madeUpEmail('auth0|6b20')).toBe(await madeUpEmail('auth0|6b20'))
    expect(await madeUpEmail('auth0|6b21')).not.toBe(await madeUpEmail('auth0|6b20'))
  })
})

describe('acceptedName', () => {
  it.each([
    ['Alex Developer', 'Alex Developer'],
    ['  Ada  ', 'Ada'],
    ['José Ñúñez', 'José Ñúñez'],
    ['李小龙', '李小龙'],
    ["O'Brien-Smith (Ops)", "O'Brien-Smith (Ops)"],
  ])('sends %j as %j', (name, sent) => {
    expect(acceptedName(name)).toBe(sent)
  })

  it.each([
    ['alex@example.com'],
    ['user_name'],
    ['Hi!'],
    ['a|b'],
    ['x'.repeat(101)],
    ['   '],
    [''],
  ])('leaves out %j', name => {
    expect(acceptedName(name)).toBeUndefined()
  })
})

describe('ensureCustomerForUser', () => {
  it('creates a user with no email and an id with `|` under the made-up email, leaving out an email as name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client, created } = makeClient()
    const solvapay = createSolvaPay({ apiClient: client })

    const ref = await solvapay.ensureCustomerForUser('auth0|new-1', { name: 'alex@example.com' })

    expect(ref).toBe('cus_1')
    expect(created).toEqual([
      {
        email: await madeUpEmail('auth0|new-1'),
        externalRef: 'auth0|new-1',
        metadata: {},
      },
    ])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('without a name'))
  })

  it('links a customer that already has the made-up email and no user id', async () => {
    const email = await madeUpEmail('auth0|old-1')
    const { client, customers } = makeClient([{ customerRef: 'cus_old', email }])
    const solvapay = createSolvaPay({ apiClient: client })

    expect(await solvapay.ensureCustomerForUser('auth0|old-1')).toBe('cus_old')
    expect(customers.get('cus_old')?.externalRef).toBe('auth0|old-1')
  })

  it('never links by a given email: the user gets their own customer under the made-up email', async () => {
    const { client, customers } = makeClient([
      { customerRef: 'cus_victim', email: 'ada@example.com' },
    ])
    const solvapay = createSolvaPay({ apiClient: client })

    const ref = await solvapay.ensureCustomerForUser('auth0|claims-ada', {
      email: 'ada@example.com',
    })

    expect(ref).not.toBe('cus_victim')
    expect(customers.get('cus_victim')?.externalRef).toBeUndefined()
    expect(customers.get(ref)?.email).toBe(await madeUpEmail('auth0|claims-ada'))
  })

  it('creates under a unique made-up address when another user holds the plain one', async () => {
    const taken = await madeUpEmail('auth0|moved')
    const { client, customers } = makeClient([
      { customerRef: 'cus_other', email: taken, externalRef: 'auth0|someone-else' },
    ])
    const solvapay = createSolvaPay({ apiClient: client })

    const ref = await solvapay.ensureCustomerForUser('auth0|moved')

    expect(ref).not.toBe('cus_other')
    expect(customers.get(ref)?.email).toMatch(/^user-[0-9a-f]{32}\.\d+@auto-created\.local$/)
    expect(customers.get(ref)?.externalRef).toBe('auth0|moved')
  })
})

describe('ensureCustomer', () => {
  it('finds the customer it made earlier for a ref with no external ref (another process, a restart)', async () => {
    const { client, customers } = makeClient()
    await createSolvaPay({ apiClient: client }).ensureCustomer('user_42')
    const again = await createSolvaPay({ apiClient: client }).ensureCustomer('user_42')

    expect(customers.size).toBe(1)
    expect(again).toBe([...customers.keys()][0])
  })

  it('makes up the email from the external ref, the key it looks customers up by', async () => {
    const { client, created } = makeClient()
    const solvapay = createSolvaPay({ apiClient: client })

    await solvapay.ensureCustomer('session-7', 'auth0|new-2', { name: 'Ada_L' })

    expect(created).toEqual([
      { email: await madeUpEmail('auth0|new-2'), externalRef: 'auth0|new-2', metadata: {} },
    ])
  })
})

describe('ensureCustomer with a given email and no external ref', () => {
  it('keeps the conflict rather than create a second customer', async () => {
    const { client, customers } = makeClient([
      { customerRef: 'cus_first', email: 'ada@example.com' },
    ])
    const solvapay = createSolvaPay({ apiClient: client })

    await expect(
      solvapay.ensureCustomer('user_7', undefined, { email: 'ada@example.com' }),
    ).rejects.toMatchObject({ code: 'customer_conflict' })
    expect(customers.size).toBe(1)
  })
})
