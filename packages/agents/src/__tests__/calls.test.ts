import { describe, expect, it } from 'vitest'
import { amountString, createAgentCalls, type AgentCall, type Allowed } from '../calls'
import { promptFacts } from '../prompt'
import { FakeAgentApi } from '../testing'

function setup(opts: { waitSeconds?: number } = {}) {
  const agentApi = new FakeAgentApi()
  const events: { event: string; fields?: Record<string, unknown> }[] = []
  let clock = 0
  const sleeps: number[] = []
  const calls = createAgentCalls({
    client: agentApi,
    maxWaitSeconds: opts.waitSeconds ?? 0,
    log: {
      info: (event, fields) => events.push({ event, fields }),
      error: (event, fields) => events.push({ event, fields }),
    },
    now: () => clock,
    sleep: async ms => {
      sleeps.push(ms)
      clock += ms
    },
  })
  return { agentApi, calls, events, sleeps, advance: (ms: number) => (clock += ms) }
}

function call(overrides: Partial<AgentCall> = {}): AgentCall {
  return {
    requestId: 'req-1',
    agentToken: 'eyJ.agent.token',
    agent: {
      agentRef: 'agt_TESTAGNT',
      principalRef: 'ppl_ABCDEFGHIJKLMNOP',
      tokenId: 'jti-1',
      expiresAt: new Date(Date.now() + 15 * 60_000),
      promptExcerpt: false,
      environment: 'sandbox',
    },
    item: 'claude-haiku-4-5',
    estimate: { amount: '0.005142', currency: 'USD' },
    prompt: null,
    signal: new AbortController().signal,
    ...overrides,
  }
}

describe('createAgentCalls', () => {
  it('authorizes once and completes at the reported cost', async () => {
    const { agentApi, calls } = setup()
    const begun = (await calls.begin(call())) as Allowed

    expect(begun).toMatchObject({ kind: 'allow', callRef: 'call_TEST0001' })
    expect(agentApi.authorizes).toEqual([
      {
        agentToken: 'eyJ.agent.token',
        requestId: 'req-1',
        item: 'claude-haiku-4-5',
        estimate: { amount: '0.005142', currency: 'USD' },
        wait: 0,
      },
    ])
    expect(
      await begun.finish({ status: 200, cost: { amount: 0.0000407, currency: 'USD' } }),
    ).toMatchObject({ source: 'reported', amount: { amount: '0.0000407', currency: 'USD' } })
    expect(agentApi.completes).toEqual([
      {
        callRef: 'call_TEST0001',
        status: 200,
        cost: { amount: '0.0000407', currency: 'USD' },
      },
    ])
  })

  it('sends the prompt facts, and the excerpt only when the token allows it', async () => {
    const { agentApi, calls } = setup()
    const prompt = promptFacts('Summarise this report.')
    await calls.begin(call({ prompt }))
    await calls.begin(
      call({ requestId: 'req-2', prompt, agent: { ...call().agent, promptExcerpt: true } }),
    )
    expect(agentApi.authorizes[0]).toMatchObject({
      promptHash: prompt.promptHash,
      toolError: false,
    })
    expect(agentApi.authorizes[0]).not.toHaveProperty('promptExcerpt')
    expect(agentApi.authorizes[1]).toMatchObject({ promptExcerpt: 'Summarise this report.' })
  })

  it("refuses with SolvaPay's own reason and sentence", async () => {
    const { agentApi, calls } = setup()
    agentApi.outcome = 'refused'
    expect(await calls.begin(call())).toEqual({
      kind: 'refused',
      reason: 'deny',
      message: agentApi.refusal.message,
    })
  })

  it('keeps asking while the owner decides, then goes ahead', async () => {
    const { agentApi, calls, sleeps } = setup({ waitSeconds: 120 })
    agentApi.waitingAnswers = 2
    expect(await calls.begin(call())).toMatchObject({ kind: 'allow', callRef: 'call_TEST0001' })
    expect(agentApi.authorizes.map(a => a.wait)).toEqual([55, 55, 55])
    expect(sleeps).toEqual([1000, 1000])
    // One call: every request carries the same request id.
    expect(new Set(agentApi.authorizes.map(a => a.requestId)).size).toBe(1)
  })

  it('tells the caller once that the call waits, after a short first authorize', async () => {
    const { agentApi, calls, events } = setup({ waitSeconds: 240 })
    agentApi.waitingAnswers = 3
    const told: unknown[] = []
    const answer = await calls.begin(
      call({ firstWaitSeconds: 3, onWaiting: held => told.push(held) }),
    )
    expect(answer).toMatchObject({ kind: 'allow' })
    // Only the first authorize is short; the rest hold as long as SolvaPay allows.
    expect(agentApi.authorizes.map(a => a.wait)).toEqual([3, 55, 55, 55])
    expect(told).toEqual([
      {
        callRef: 'call_TEST0001',
        approvalRef: expect.stringMatching(/^apr_/),
        message: agentApi.waitingMessage,
        expiresAt: expect.any(String),
      },
    ])
    // Each wait is still logged.
    expect(events.filter(e => e.event === 'call.waiting')).toHaveLength(3)
  })

  it('does not tell the caller about a wait it refuses instead', async () => {
    const { agentApi, calls } = setup({ waitSeconds: 0 })
    agentApi.waitingAnswers = 1
    const told: unknown[] = []
    expect(await calls.begin(call({ onWaiting: held => told.push(held) }))).toMatchObject({
      reason: 'ask',
    })
    expect(told).toEqual([])
  })

  it.each([-1, 2.5])('refuses a first wait of %d', async firstWaitSeconds => {
    const { calls } = setup({ waitSeconds: 60 })
    await expect(calls.begin(call({ firstWaitSeconds }))).rejects.toThrow('firstWaitSeconds')
  })

  it.each([
    [
      'throws',
      () => {
        throw new Error('stream closed')
      },
    ],
    [
      'rejects',
      async () => {
        throw new Error('stream closed')
      },
    ],
  ])('logs a notice that %s and goes on waiting', async (_how, onWaiting) => {
    const { agentApi, calls, events } = setup({ waitSeconds: 120 })
    agentApi.waitingAnswers = 1
    expect(await calls.begin(call({ onWaiting }))).toMatchObject({ kind: 'allow' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(events.filter(e => e.event === 'call.on_waiting_failed')).toEqual([
      {
        event: 'call.on_waiting_failed',
        fields: expect.objectContaining({ callRef: 'call_TEST0001', error: 'stream closed' }),
      },
    ])
  })

  it('waits no longer than the merchant allows, then refuses with what SolvaPay said', async () => {
    const { agentApi, calls } = setup({ waitSeconds: 2 })
    agentApi.waitingAnswers = 10
    expect(await calls.begin(call())).toEqual({
      kind: 'refused',
      reason: 'approval_timed_out',
      message: agentApi.waitingMessage,
    })
    expect(agentApi.authorizes.map(a => a.wait)).toEqual([2, 1, 0])
  })

  it('refuses as ask at once when the merchant does not hold calls', async () => {
    const { agentApi, calls } = setup({ waitSeconds: 0 })
    agentApi.waitingAnswers = 1
    expect(await calls.begin(call())).toMatchObject({ kind: 'refused', reason: 'ask' })
    expect(agentApi.authorizes).toHaveLength(1)
  })

  it('stops waiting when the caller goes away', async () => {
    const { agentApi, calls } = setup({ waitSeconds: 120 })
    agentApi.waitingAnswers = 5
    const gone = new AbortController()
    gone.abort()
    expect(await calls.begin(call({ signal: gone.signal }))).toMatchObject({
      reason: 'approval_client_closed',
    })
  })

  it('refuses an agent SolvaPay does not accept, and never lets a call through unchecked', async () => {
    const { agentApi, calls } = setup()
    agentApi.failAuthorize = 401
    expect(await calls.begin(call())).toMatchObject({ reason: 'agent_not_accepted' })
    agentApi.failAuthorize = 503
    expect(await calls.begin(call())).toMatchObject({ reason: 'unavailable' })
  })

  it('refuses as unavailable, not as the agent, when SolvaPay refuses the merchant', async () => {
    const { agentApi, calls } = setup()
    agentApi.failAuthorize = 403
    agentApi.failAuthorizeCode = 'environment_mismatch'
    expect(await calls.begin(call())).toMatchObject({ reason: 'agent_not_accepted' })
    agentApi.failAuthorizeCode = undefined
    expect(await calls.begin(call())).toMatchObject({ reason: 'agent_not_accepted' })
    // Agent payments off, or a secret key for the other environment: the merchant's to fix.
    for (const code of ['feature_not_enabled', 'key_env_mismatch']) {
      agentApi.failAuthorizeCode = code
      expect(await calls.begin(call())).toMatchObject({ reason: 'unavailable' })
    }
  })

  it('completes a call that never reached the upstream as a failure, so nothing is charged', async () => {
    const { agentApi, calls } = setup()
    const begun = (await calls.begin(call())) as Allowed
    await begun.release('upstream_unreachable')
    expect(agentApi.completes).toEqual([
      { callRef: 'call_TEST0001', status: 502, cost: null, interrupted: 'upstream_unreachable' },
    ])
  })

  it('logs a complete SolvaPay could not take, and completes a call once', async () => {
    const { agentApi, calls, events } = setup()
    agentApi.failComplete = 503
    const begun = (await calls.begin(call())) as Allowed
    expect(await begun.finish({ status: 200, cost: null })).toBeNull()
    expect(events.map(e => e.event)).toContain('call.complete_failed')
    await expect(begun.finish({ status: 200, cost: null })).rejects.toThrow('already completed')
  })
})

describe('amountString', () => {
  it('writes an amount with up to 8 places and no float noise', () => {
    expect(amountString(0.0000407)).toBe('0.0000407')
    expect(amountString(0.1 + 0.2)).toBe('0.3')
    expect(amountString(0)).toBe('0')
  })
})
