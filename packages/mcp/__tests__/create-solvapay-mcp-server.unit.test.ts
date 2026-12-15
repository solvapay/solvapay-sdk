import { describe, expect, it, vi, beforeEach } from 'vitest'
import { z } from 'zod'
import { MCP_TOOL_NAMES, MCP_PROMPT_NAMES, VIEWER_TOOL_NAME } from '@solvapay/mcp-core'
import { PaywallStructuredContentSchema, createSolvaPay } from '@solvapay/server'
import type { SolvaPayClient } from '@solvapay/server'
import { createSolvaPayMcpServer } from '../src'

// Stub the filesystem read for the UI resource so the helper can be tested
// without a real HTML bundle on disk.
vi.mock('node:fs/promises', () => ({
  default: {
    readFile: vi.fn().mockResolvedValue('<html></html>'),
  },
}))

function makeSolvaPay() {
  const client = {
    checkLimits: vi.fn().mockResolvedValue({ withinLimits: true, remaining: 1, plan: 'free' }),
    trackUsage: vi.fn().mockResolvedValue(undefined),
    createCustomer: vi.fn().mockResolvedValue({ customerRef: 'cus_new' }),
    getCustomer: vi.fn().mockResolvedValue({ customerRef: 'cus_existing' }),
    createCheckoutSession: vi
      .fn()
      .mockResolvedValue({ sessionId: 'sess_1', checkoutUrl: 'https://example.com/sess_1' }),
    getPlatformConfig: vi.fn().mockResolvedValue({ stripePublishableKey: 'pk_test_123' }),
  } as unknown as SolvaPayClient
  return createSolvaPay({ apiClient: client })
}

/**
 * Capture everything `createSolvaPayMcpServer` registers on the MCP
 * server. We only need `registerTool` / `registerResource` to be callable
 * — the `@modelcontextprotocol/ext-apps` helpers normalise the options
 * before delegating to these methods.
 */
function buildTestServer(overrides: Partial<Parameters<typeof createSolvaPayMcpServer>[0]> = {}) {
  const solvaPay = makeSolvaPay()
  const server = createSolvaPayMcpServer({
    solvaPay,
    productRef: 'prd_test',
    resourceUri: 'ui://test/view.html',
    htmlPath: '/tmp/fake/view.html',
    publicBaseUrl: 'https://example.com',
    ...overrides,
  })
  return { server, solvaPay }
}

describe('createSolvaPayMcpServer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects non-http public base URLs', () => {
    const solvaPay = makeSolvaPay()
    expect(() =>
      createSolvaPayMcpServer({
        solvaPay,
        productRef: 'prd_test',
        resourceUri: 'ui://test/view.html',
        htmlPath: '/tmp/fake/view.html',
        publicBaseUrl: 'ui://nope',
      }),
    ).toThrow(/http\(s\)/)
  })

  it('registers the full transport surface', () => {
    const { server } = buildTestServer()
    // The MCP SDK exposes registered tools via an internal collection; use
    // the listTools method available on McpServer.
    // @ts-expect-error — accessing private _registeredTools for test coverage
    const toolNames = Object.keys(server._registeredTools ?? {})
    const expected = [
      MCP_TOOL_NAMES.createPayment,
      MCP_TOOL_NAMES.processPayment,
      MCP_TOOL_NAMES.createHostedSession,
      MCP_TOOL_NAMES.setRenewal,
      MCP_TOOL_NAMES.activatePlan,
      MCP_TOOL_NAMES.attachBusinessDetails,
      MCP_TOOL_NAMES.getHistory,
      VIEWER_TOOL_NAME,
    ]
    for (const name of expected) {
      expect(toolNames).toContain(name)
    }
    // `check_usage` was removed when credits + usage folded into the
    // account view.
    expect(toolNames).not.toContain('check_usage')
  })

  it('registers attach_business_details so the checkout Payment step can compute tax (DEV-650)', () => {
    // Regression guard: the descriptor list (mcp-core) already covered
    // this tool, but the server-factory registration assertion did not —
    // an omitted/stale registration surfaced only at runtime as
    // `MCP error -32602: Tool attach_business_details not found` when the
    // checkout auto-attached consumer details on the Payment step.
    const { server } = buildTestServer()
    // @ts-expect-error — accessing private _registeredTools for test coverage
    const toolNames = Object.keys(server._registeredTools ?? {})
    expect(toolNames).toContain(MCP_TOOL_NAMES.attachBusinessDetails)
  })

  it('gates the viewer view enum on the views option', () => {
    const { server } = buildTestServer({ views: ['checkout'] })
    // @ts-expect-error — accessing private _registeredTools for test coverage
    const toolNames = Object.keys(server._registeredTools ?? {})
    expect(toolNames).toContain(VIEWER_TOOL_NAME)
    expect(toolNames).not.toContain('open_paywall')
  })

  it('invokes the additionalTools hook with a bound registerPayable', () => {
    const additional = vi.fn()
    buildTestServer({ additionalTools: additional })
    expect(additional).toHaveBeenCalledOnce()
    const ctx = additional.mock.calls[0][0]
    expect(ctx.productRef).toBe('prd_test')
    expect(ctx.resourceUri).toBe('ui://test/view.html')
    expect(typeof ctx.registerPayable).toBe('function')
    expect(typeof ctx.registerFree).toBe('function')
  })

  it('registers the slash-command prompts by default', () => {
    const { server } = buildTestServer()
    // @ts-expect-error — private registry used for coverage only
    const promptNames = Object.keys(server._registeredPrompts ?? {})
    expect(promptNames.sort()).toEqual(
      [
        MCP_PROMPT_NAMES.activatePlan,
        MCP_PROMPT_NAMES.manageAccount,
        MCP_PROMPT_NAMES.topup,
        MCP_PROMPT_NAMES.upgrade,
      ].sort(),
    )
  })

  it('opts out of prompts when registerPrompts: false', () => {
    const { server } = buildTestServer({ registerPrompts: false })
    // @ts-expect-error — private registry used for coverage only
    const promptNames = Object.keys(server._registeredPrompts ?? {})
    expect(promptNames).toEqual([])
  })

  it('only registers prompts for enabled views', () => {
    const { server } = buildTestServer({ views: ['checkout', 'account'] })
    // @ts-expect-error — private registry used for coverage only
    const promptNames = Object.keys(server._registeredPrompts ?? {})
    // `/activate_plan` is wired to the checkout view (it opens the
    // embedded plan picker when called without a planRef).
    expect(promptNames.sort()).toEqual(
      [
        MCP_PROMPT_NAMES.activatePlan,
        MCP_PROMPT_NAMES.manageAccount,
        MCP_PROMPT_NAMES.upgrade,
      ].sort(),
    )
  })

  it('registers the docs overview resource by default', () => {
    const { server } = buildTestServer()
    // @ts-expect-error — private registry used for coverage only
    const resourceUris = Object.keys(server._registeredResources ?? {})
    expect(resourceUris).toContain('docs://solvapay/overview.md')
  })

  it('registers the bootstrap resource by default', () => {
    const { server } = buildTestServer()
    // @ts-expect-error — private registry used for coverage only
    const resourceUris = Object.keys(server._registeredResources ?? {})
    expect(resourceUris).toContain('solvapay://bootstrap.json')
  })

  it('opts out of the docs resource when registerDocsResources: false', () => {
    const { server } = buildTestServer({ registerDocsResources: false })
    // @ts-expect-error — private registry used for coverage only
    const resourceUris = Object.keys(server._registeredResources ?? {})
    expect(resourceUris).not.toContain('docs://solvapay/overview.md')
  })

  it('leads the account description with trigger phrases, not sibling-tool tails', () => {
    const { server } = buildTestServer()
    // @ts-expect-error — private registry used for coverage only
    const registered = server._registeredTools ?? {}
    const account = registered[VIEWER_TOOL_NAME]
    expect(account?.description).toContain('upgrade')
    expect(account?.description).toContain('change plan')
    expect(account?.description).not.toContain('Also available')
  })

  describe('tool annotations', () => {
    it('flows readOnly + idempotent annotations on the viewer intent tool', () => {
      const { server } = buildTestServer()
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const viewer = registered[VIEWER_TOOL_NAME]
      expect(viewer?.annotations).toEqual({
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      })
      const activate = registered[MCP_TOOL_NAMES.activatePlan]
      expect(activate?.annotations?.readOnlyHint).toBe(false)
    })

    it('registerPayable appends the account hint to paid tool descriptions', () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('search', {
            product: 'prd_x',
            description: 'Search documents.',
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      expect(registered['search']?.description).toBe(
        'Search documents. Paid tool — call `account` for current balance and cost per call.',
      )
    })

    it("registerPayable keeps a tool's own recoveryTools", () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('search', {
            product: 'prd_x',
            description: 'Search documents.',
            handler: async () => ({ ok: true }),
            recoveryTools: { views: [] },
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      expect(registered['search']?.description).toBe('Search documents. Paid tool.')
    })

    it('registerPayable unions merchant outputSchema with the paywall gate schema', () => {
      const schema = z.object({ symbol: z.string() })
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('with_schema', {
            product: 'prd_x',
            schema: { q: z.string() },
            outputSchema: schema,
            handler: async () => ({ ok: true }),
          })
          registerPayable('without_schema', {
            product: 'prd_x',
            schema: { q: z.string() },
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const registeredSchema = registered['with_schema']?.outputSchema
      expect(registeredSchema).toBeDefined()
      expect(registeredSchema).not.toBe(schema)

      const success = registeredSchema?.safeParse({ symbol: 'AAPL' })
      expect(success?.success).toBe(true)

      const gate = registeredSchema?.safeParse({
        kind: 'payment_required',
        product: 'prd_x',
        checkoutUrl: 'https://example.com/checkout',
        message: 'Payment required',
      })
      expect(gate?.success).toBe(true)

      // Sanity: the paywall schema alone is narrower than the union.
      expect(
        PaywallStructuredContentSchema.safeParse({ symbol: 'AAPL' }).success,
      ).toBe(false)

      expect(registered['without_schema']?.outputSchema).toBeUndefined()
    })

    it('registerPayable defaults to readOnly + openWorld for data tools', () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('search', {
            product: 'prd_x',
            schema: { q: z.string() },
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const search = registered['search']
      expect(search?.annotations).toEqual({
        readOnlyHint: true,
        openWorldHint: true,
      })
    })

    it('registerPayable respects explicit destructive override', () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('submit_order', {
            product: 'prd_x',
            schema: { id: z.string() },
            annotations: { readOnlyHint: false, destructiveHint: true },
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const submit = registered['submit_order']
      expect(submit?.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: true,
      })
    })
  })

  describe('tool _meta.ui descriptor', () => {
    it('does NOT advertise _meta.ui.resourceUri on merchant payable tools (text-only paywall; widget reserved for intent tools)', () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('search_knowledge', {
            title: 'Search (test)',
            schema: { query: z.string() },
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const payable = registered['search_knowledge']
      const ui = (payable?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui
      // Merchant payable tools intentionally carry no
      // `_meta.ui.resourceUri`: the descriptor-advertising contract
      // per SEP-1865 says hosts MUST open the iframe on every call,
      // so stamping it meant data tools triggered an empty widget on
      // every successful call. Paywall / nudge / activation
      // responses are text-only narrations now.
      expect(ui?.resourceUri).toBeUndefined()
      // SolvaPay intent tools — where opening the iframe IS the UX —
      // still advertise their UI resource.
      const account = registered[VIEWER_TOOL_NAME]
      const accountUi = (
        account?._meta as { ui?: { resourceUri?: string } } | undefined
      )?.ui
      expect(accountUi?.resourceUri).toBe('ui://test/view.html')
    })

    it('stamps _meta.ui.visibility and openai/widgetAccessible on UI-only transport tools but not intent tools', () => {
      const { server } = buildTestServer()
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const createPayment = registered[MCP_TOOL_NAMES.createPayment]
      const transportMeta = createPayment?._meta as
        | { ui?: { visibility?: readonly string[] } }
        | undefined
      expect(transportMeta?.ui?.visibility).toEqual(['app'])
      expect(
        (createPayment?._meta as Record<string, unknown> | undefined)?.['openai/widgetAccessible'],
      ).toBe(true)

      const account = registered[VIEWER_TOOL_NAME]
      const intentUi = (
        account?._meta as { ui?: { visibility?: readonly string[] } } | undefined
      )?.ui
      expect(intentUi?.visibility).not.toEqual(['app'])
      expect(
        (account?._meta as Record<string, unknown> | undefined)?.['openai/widgetAccessible'],
      ).toBeUndefined()
    })

    it('stamps _meta.ui.icons on every intent tool when branding is provided', () => {
      const { server } = buildTestServer({
        branding: {
          brandName: 'Acme',
          iconUrl: 'https://cdn.acme.test/icon.png',
          logoUrl: 'https://cdn.acme.test/logo.png',
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const account = registered[VIEWER_TOOL_NAME]
      const ui = (
        account?._meta as
          | { ui?: { icons?: Array<{ src: string }> } }
          | undefined
      )?.ui
      expect(ui?.icons?.[0]?.src).toBe('https://cdn.acme.test/icon.png')
    })

    it('falls back to logoUrl when branding omits iconUrl', () => {
      const { server } = buildTestServer({
        branding: {
          brandName: 'Acme',
          logoUrl: 'https://cdn.acme.test/logo.png',
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const account = registered[VIEWER_TOOL_NAME]
      const ui = (
        account?._meta as
          | { ui?: { icons?: Array<{ src: string }> } }
          | undefined
      )?.ui
      expect(ui?.icons?.[0]?.src).toBe('https://cdn.acme.test/logo.png')
    })

    it('uses branding.brandName as the MCP Implementation name', () => {
      const { server } = buildTestServer({
        branding: {
          brandName: 'Acme',
          iconUrl: 'https://cdn.acme.test/icon.png',
        },
      })
      // McpServer exposes the underlying Server via `.server`, which
      // stores the implementation info passed to its constructor.
      // Access via `_serverInfo` since there's no public getter.
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.name).toBe('Acme')
    })

    it('explicit serverName wins over branding.brandName', () => {
      const { server } = buildTestServer({
        serverName: 'acme-protocol-id',
        branding: { brandName: 'Acme' },
      })
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.name).toBe('acme-protocol-id')
    })

    it('stamps branding.iconUrl into Implementation.icons on initialize', () => {
      // MCP hosts (Claude Web / Desktop) paint the chrome strip from
      // `serverInfo.icons[0]` returned at `initialize` — stamping the
      // merchant icon there is what swaps the default globe for the
      // merchant mark. `sizes: ['any', '512x512']` mirrors the
      // `deriveIcons` projection for square `iconUrl` input.
      const { server } = buildTestServer({
        branding: {
          brandName: 'Acme',
          iconUrl: 'https://cdn.acme.test/icon.png',
          logoUrl: 'https://cdn.acme.test/logo.png',
        },
      })
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.icons?.[0]?.src).toBe('https://cdn.acme.test/icon.png')
      expect(info?.icons?.[0]?.sizes).toEqual(['any', '512x512'])
    })

    it('falls back to branding.logoUrl for Implementation.icons when iconUrl is missing', () => {
      const { server } = buildTestServer({
        branding: {
          brandName: 'Acme',
          logoUrl: 'https://cdn.acme.test/logo.png',
        },
      })
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.icons?.[0]?.src).toBe('https://cdn.acme.test/logo.png')
    })

    it('omits Implementation.icons when branding has no icon assets', () => {
      // Without either `iconUrl` or `logoUrl`, `deriveIcons` returns
      // `undefined` and we skip the field entirely so the handshake
      // matches the zero-branding baseline — no empty `icons: []` that
      // could fail stricter host validators.
      const { server } = buildTestServer({
        branding: { brandName: 'Acme' },
      })
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.icons).toBeUndefined()
    })

    it('omits Implementation.icons when no branding is passed at all', () => {
      const { server } = buildTestServer()
      // @ts-expect-error — private state used for coverage only
      const info = server.server?._serverInfo ?? server.server?.['_serverInfo']
      expect(info?.icons).toBeUndefined()
    })

    it('forwards icons into _meta.ui.icons on registerPayable', () => {
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable }) => {
          registerPayable('search_branded', {
            title: 'Branded search',
            schema: { query: z.string() },
            icons: [{ src: 'https://cdn.acme.test/icon.png', sizes: ['512x512'] }],
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const branded = registered['search_branded']
      const ui = (
        branded?._meta as
          | { ui?: { icons?: Array<{ src: string }> } }
          | undefined
      )?.ui
      expect(ui?.icons?.[0]?.src).toBe('https://cdn.acme.test/icon.png')
    })

    it('respects an explicit opt-in descriptor-level UI link on payable tools (merchant override)', () => {
      // Text-only paywall is the default, but merchants who
      // deliberately want the iframe opened on every call can still
      // opt in by passing `meta: { ui: { resourceUri } }`. The
      // descriptor merge leaves explicit values untouched.
      const { server } = buildTestServer({
        additionalTools: ({ registerPayable, resourceUri }) => {
          registerPayable('always_open', {
            title: 'Always open (test)',
            schema: { query: z.string() },
            meta: { ui: { resourceUri } },
            handler: async () => ({ ok: true }),
          })
        },
      })
      // @ts-expect-error — private registry used for coverage only
      const registered = server._registeredTools ?? {}
      const alwaysOpen = registered['always_open']
      const ui = (alwaysOpen?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui
      expect(ui?.resourceUri).toBe('ui://test/view.html')
    })

    it('advertises prefersBorder: true on the app UI resource (host owns the frame)', () => {
      // Claude Desktop and ChatGPT frame the iframe regardless of the
      // flag, so the widget paints no outer frame of its own. Asking
      // compliant hosts for their border keeps exactly one frame
      // everywhere instead of a host card nested around ours.
      const { server } = buildTestServer()
      // @ts-expect-error — private registry used for coverage only
      const resources = server._registeredResources ?? {}
      const entry = resources['ui://test/view.html']
      const metaUi = (
        entry?.metadata?._meta as { ui?: { prefersBorder?: boolean } } | undefined
      )?.ui
      expect(metaUi?.prefersBorder).toBe(true)
    })

  })
})
