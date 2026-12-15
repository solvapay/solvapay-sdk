import { describe, expect, it, vi } from 'vitest'
import { createSolvaPay } from '../src'
import type { LimitResponseWithPlan, SolvaPayClient } from '../src/types'

const PREVIEW: LimitResponseWithPlan = {
  withinLimits: true,
  remaining: 5,
  meterName: 'free-previews',
  used: 0,
  limit: 5,
} as LimitResponseWithPlan

const FREE_LIMIT = {
  meter: 'free-previews',
  cap: 5,
  scope: 'rolling_window' as const,
  windowDays: 30,
}

function client(overrides: Partial<SolvaPayClient> = {}): SolvaPayClient {
  return {
    checkLimits: vi.fn().mockResolvedValue(PREVIEW),
    trackUsage: vi.fn().mockResolvedValue({}),
    getCustomer: vi.fn().mockResolvedValue({ customerRef: 'cus_free' }),
    createCustomer: vi.fn().mockResolvedValue({ customerRef: 'cus_free' }),
    createCheckoutSession: vi.fn(),
    createCustomerSession: vi.fn(),
    ...overrides,
  } as unknown as SolvaPayClient
}

describe('freeLimit — decide + trackUsage', () => {
  it('sends freeAllowance and keys the cache on the free meter', async () => {
    const api = client()
    const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      { product: 'prd_api', toolName: 'preview_quote', freeLimit: FREE_LIMIT },
    )
    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      { product: 'prd_api', toolName: 'preview_profile', freeLimit: FREE_LIMIT },
    )

    expect(api.checkLimits).toHaveBeenCalledTimes(1)
    expect(api.checkLimits).toHaveBeenCalledWith(
      expect.objectContaining({
        customerRef: 'cus_free',
        productRef: 'prd_api',
        meterName: 'free-previews',
        freeAllowance: FREE_LIMIT,
        includeCheckoutSession: true,
      }),
    )
  })

  it('does not share a cache entry across different free meters', async () => {
    const api = client()
    const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      { product: 'prd_api', freeLimit: FREE_LIMIT },
    )
    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      {
        product: 'prd_api',
        freeLimit: { ...FREE_LIMIT, meter: 'free-requests' },
      },
    )

    expect(api.checkLimits).toHaveBeenCalledTimes(2)
  })

  it('invalidateLimits still drops the free-meter cache entry', async () => {
    const api = client()
    const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      { product: 'prd_api', freeLimit: FREE_LIMIT },
    )
    solvaPay.paywall.invalidateLimits('cus_free', 'prd_api')
    await solvaPay.paywall.decide(
      { auth: { customer_ref: 'cus_free' } },
      { product: 'prd_api', freeLimit: FREE_LIMIT },
    )

    expect(api.checkLimits).toHaveBeenCalledTimes(2)
  })

  it('throws identity_required for an anonymous free-tool caller', async () => {
    const solvaPay = createSolvaPay({ apiClient: client() })

    await expect(
      solvaPay.paywall.decide({}, { product: 'prd_api', freeLimit: FREE_LIMIT }),
    ).rejects.toMatchObject({
      name: 'SolvaPayError',
      status: 401,
      code: 'identity_required',
    })
  })

  it('stamps usageClass included on paid success with no consequence', async () => {
    const api = client({
      checkLimits: vi.fn().mockResolvedValue({
        withinLimits: true,
        remaining: 9,
        meterName: 'requests',
      }),
    })
    const solvaPay = createSolvaPay({ apiClient: api })
    const handler = vi.fn().mockResolvedValue({ ok: true })
    const protectedHandler = await solvaPay.payable({ product: 'prd_api' }).function(handler)

    await protectedHandler({ auth: { customer_ref: 'cus_free' } })

    expect(api.trackUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'success',
        metadata: expect.objectContaining({ usageClass: 'included' }),
      }),
    )
    expect(
      (api.trackUsage as ReturnType<typeof vi.fn>).mock.calls[0][0].metadata,
    ).not.toHaveProperty('meterName')
  })

  it('stamps usageClass overage when decide consequence is overage', async () => {
    const api = client({
      checkLimits: vi.fn().mockResolvedValue({
        withinLimits: true,
        remaining: 0,
        overage: true,
        meterName: 'requests',
      }),
    })
    const solvaPay = createSolvaPay({ apiClient: api })
    const handler = vi.fn().mockResolvedValue({ ok: true })
    const protectedHandler = await solvaPay.payable({ product: 'prd_api' }).function(handler)

    await protectedHandler({ auth: { customer_ref: 'cus_free' } })

    expect(api.trackUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'success',
        metadata: expect.objectContaining({ usageClass: 'overage' }),
      }),
    )
  })

  it('writes meterName and not usageClass on free success events', async () => {
    const api = client()
    const solvaPay = createSolvaPay({ apiClient: api })
    const handler = vi.fn().mockResolvedValue({ ok: true })
    const protectedHandler = await solvaPay
      .payable({ product: 'prd_api', freeLimit: FREE_LIMIT, toolName: 'preview_quote' })
      .function(handler)

    await protectedHandler({ auth: { customer_ref: 'cus_free' } })

    const meta = (api.trackUsage as ReturnType<typeof vi.fn>).mock.calls[0][0].metadata as Record<
      string,
      unknown
    >
    expect(meta.meterName).toBe('free-previews')
    expect(meta.toolName).toBe('preview_quote')
    expect(meta).not.toHaveProperty('usageClass')
  })

  it('bills a call the plan allowed after the free allowance was spent', async () => {
    const api = client({
      // The backend falls through to the customer's plan once the allowance
      // is spent and answers with the plan's meter (here none: unlimited).
      checkLimits: vi.fn().mockResolvedValue({ withinLimits: true, remaining: -1 }),
    })
    const solvaPay = createSolvaPay({ apiClient: api })
    const handler = vi.fn().mockResolvedValue({ ok: true })
    const protectedHandler = await solvaPay
      .payable({ product: 'prd_api', freeLimit: FREE_LIMIT, toolName: 'preview_quote' })
      .function(handler)

    await protectedHandler({ auth: { customer_ref: 'cus_free' } })

    const event = (api.trackUsage as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      metadata: Record<string, unknown>
    }
    expect(handler).toHaveBeenCalled()
    expect(event.metadata).not.toHaveProperty('meterName')
    expect(event.metadata.usageClass).toBe('included')
    expect(JSON.stringify(event)).not.toContain('free-previews')
  })

  it("bills a plan-allowed call on the payable's own meter when the API names none", async () => {
    const api = client({
      checkLimits: vi.fn().mockResolvedValue({ withinLimits: true, remaining: -1 }),
    })
    const solvaPay = createSolvaPay({ apiClient: api })
    const protectedHandler = await solvaPay
      .payable({ product: 'prd_api', meterName: 'searches', freeLimit: FREE_LIMIT })
      .function(vi.fn().mockResolvedValue({ ok: true }))

    await protectedHandler({ auth: { customer_ref: 'cus_free' } })

    expect(api.checkLimits).toHaveBeenCalledWith(
      expect.objectContaining({ meterName: 'free-previews', freeAllowance: FREE_LIMIT }),
    )
    const event = (api.trackUsage as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      metadata: Record<string, unknown>
    }
    expect(event.metadata.action).toBe('searches')
    expect(event.metadata.usageClass).toBe('included')
    expect(event.metadata).not.toHaveProperty('meterName')
  })

  it("gate() bills a plan-allowed call on the payable's own meter when the API names none", async () => {
    const api = client({
      checkLimits: vi.fn().mockResolvedValue({ withinLimits: true, remaining: -1 }),
    })
    const solvaPay = createSolvaPay({ apiClient: api })
    const result = await solvaPay
      .payable({ product: 'prd_api', meterName: 'searches', freeLimit: FREE_LIMIT })
      .gate(new Request('http://localhost/api/search'), { getCustomerRef: () => 'cus_free' })
    if (result.kind !== 'allow') throw new Error('expected allow')

    result.trackSuccess()
    await vi.waitFor(() => expect(api.trackUsage).toHaveBeenCalled())

    const event = (api.trackUsage as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      metadata: Record<string, unknown>
    }
    expect(event.metadata.action).toBe('searches')
    expect(event.metadata.usageClass).toBe('included')
  })

  describe('a check the plan answered counts down the plan meter once', () => {
    const planAnswer = (remaining: number) => ({
      withinLimits: true,
      remaining,
      planRef: 'pln_pro',
      meterName: 'requests',
    })
    const freeCall = { product: 'prd_api', freeLimit: FREE_LIMIT }
    const paidCall = { product: 'prd_api', meterName: 'requests' }
    const who = { auth: { customer_ref: 'cus_free' } }

    it('gates an overlapping call once a capped plan has no units left', async () => {
      // Call B starts after A's check resolved but before A's usage is
      // recorded, so the API would still answer remaining: 1.
      const api = client({ checkLimits: vi.fn().mockResolvedValue(planAnswer(1)) })
      const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

      const a = await solvaPay.paywall.decide(who, freeCall)
      const b = await solvaPay.paywall.decide(who, freeCall)

      expect(a.outcome).toBe('allow')
      expect(b.outcome).toBe('gate')
      // B's refusal asks the API for a link; it still allows, so B stays refused.
      expect(api.checkLimits).toHaveBeenCalledTimes(2)
    })

    it('shares one countdown with a paid tool on the same plan meter', async () => {
      const api = client({ checkLimits: vi.fn().mockResolvedValue(planAnswer(3)) })
      const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

      await solvaPay.paywall.decide(who, freeCall) // fetch: 3, claims 1
      await solvaPay.paywall.decide(who, paidCall) // cache: 1 left
      await solvaPay.paywall.decide(who, freeCall) // cache: 0 left, entry dropped
      expect(api.checkLimits).toHaveBeenCalledTimes(1)

      await solvaPay.paywall.decide(who, paidCall)
      expect(api.checkLimits).toHaveBeenCalledTimes(2)
    })

    it('asks the API again once its own plan answer is older than the TTL', async () => {
      // A paid tool keeps the plan meter's entry fresh, but the free tool
      // follows it only for one TTL after its own check, so it sees a free
      // allowance that renewed.
      vi.useFakeTimers()
      try {
        const checkLimits = vi
          .fn()
          .mockResolvedValueOnce(planAnswer(5))
          .mockResolvedValueOnce(planAnswer(5))
          .mockResolvedValue(PREVIEW)
        const api = client({ checkLimits })
        const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 1_000 })

        await solvaPay.paywall.decide(who, freeCall) // plan answer, alias set
        vi.advanceTimersByTime(1_500)
        await solvaPay.paywall.decide(who, paidCall) // fresh plan-meter entry
        await solvaPay.paywall.decide(who, freeCall)

        expect(checkLimits).toHaveBeenCalledTimes(3)
      } finally {
        vi.useRealTimers()
      }
    })

    it("replaces a paid tool's older entry for the plan meter", async () => {
      const checkLimits = vi
        .fn()
        .mockResolvedValueOnce(planAnswer(5))
        .mockResolvedValueOnce(planAnswer(2))
        .mockResolvedValue(planAnswer(9))
      const api = client({ checkLimits })
      const solvaPay = createSolvaPay({ apiClient: api, limitsCacheTTL: 60_000 })

      await solvaPay.paywall.decide(who, paidCall) // fetch: 5, caches 4
      await solvaPay.paywall.decide(who, freeCall) // fetch: 2, caches 1 for both
      await solvaPay.paywall.decide(who, paidCall) // cache: 0 left, entry dropped
      expect(checkLimits).toHaveBeenCalledTimes(2)

      await solvaPay.paywall.decide(who, freeCall)
      expect(checkLimits).toHaveBeenCalledTimes(3)
    })
  })
})

describe('the refusal right after the last free call', () => {
  // As the spike's merchant server saw it: one free lookup, then a refusal
  // from the SDK's own count. The API's allowing answer has no link.
  const ONE_FREE = { meter: 'free-lookups', cap: 1, scope: 'lifetime' as const }
  const allowed = {
    withinLimits: true,
    remaining: 1,
    used: 0,
    limit: 1,
    meterName: 'free-lookups',
  } as LimitResponseWithPlan
  const refused = {
    withinLimits: false,
    remaining: 0,
    used: 1,
    limit: 1,
    meterName: 'free-lookups',
    paywallReason: 'limit_reached',
    checkoutUrl: 'https://checkout.example.test/s/free',
    plans: [
      {
        reference: 'pln_PRO',
        name: 'Pro',
        type: 'recurring',
        price: 900,
        currency: 'USD',
        requiresPayment: true,
        checkoutUrl: 'https://checkout.example.test/s/free?plan=pln_PRO',
      },
    ],
  } as unknown as LimitResponseWithPlan

  it('carries the API’s checkout link and usage', async () => {
    const checkLimits = vi.fn().mockResolvedValueOnce(allowed).mockResolvedValueOnce(refused)
    const solvaPay = createSolvaPay({ apiClient: client({ checkLimits }), limitsCacheTTL: 60_000 })
    const who = { auth: { customer_ref: 'cus_free' } }
    const call = { product: 'prd_api', freeLimit: ONE_FREE }

    expect((await solvaPay.paywall.decide(who, call)).outcome).toBe('allow')
    const second = await solvaPay.paywall.decide(who, call)

    expect(second.outcome).toBe('gate')
    if (second.outcome !== 'gate') return
    expect(second.gate.checkoutUrl).toBe('https://checkout.example.test/s/free')
    expect(second.gate.included).toEqual({ total: 1, used: 1, remaining: 0 })
    expect(second.gate.message).toContain('https://checkout.example.test/s/free')
    expect(checkLimits).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeCheckoutSession: true, freeAllowance: ONE_FREE }),
    )
  })
})
