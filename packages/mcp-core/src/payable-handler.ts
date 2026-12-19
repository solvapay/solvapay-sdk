/**
 * `buildPayableHandler(solvaPay, ctx, handler)` — framework-neutral
 * wrapper that produces an MCP tool handler enforcing the SolvaPay
 * paywall.
 *
 * Merchant handlers receive a `ResponseContext` as their second
 * argument and return the `ResponseResult` envelope produced by
 * `ctx.respond(data, options?)`. `buildPayableHandler` unwraps the
 * envelope and — for text-only paywall / nudge responses — ships
 * a clean narration + structuredContent pair without routing through
 * any widget iframe.
 *
 * Per SEP-1865 / MCP Apps (2026-01-26), the widget iframe for payable
 * data tools has been deprecated outright: merchant-registered
 * paywalled tools no longer advertise `_meta.ui.resourceUri` at the
 * descriptor level, so hosts never open an uninvited iframe on a
 * successful tool call. Paywall / nudge / activation responses are
 * plain text narrations naming the recovery tool (`account` /
 * `activate_plan`) and inlining `gate.checkoutUrl` for
 * terminal-only hosts.
 *
 * The widget iframe is reserved for the three SolvaPay intent tools
 * (`account`) where the user deliberately
 * asked for a checkout UI.
 *
 * Every SolvaPay MCP adapter (`@solvapay/mcp`, future `fastmcp`
 * adapters) wraps this in its framework-specific `registerTool` /
 * `registerAppTool` call.
 */

import type {
  LimitResponseWithPlan,
  ProtectHandlerContext,
  SolvaPay,
  FreeLimit,
  RecoveryTools,
} from '@solvapay/server'
import { buildNudgeMessage, creditSignals, isPaywallStructuredContent } from '@solvapay/server'
import type { BuildBootstrapPayloadFn } from './bootstrap-payload'
import { buildResponseContext } from './response-context'
import { assertResponseResult } from './response-envelope'
import type {
  BootstrapPayload,
  McpToolExtra,
  PaywallToolResult,
  ResponseContext,
  ResponseResult,
  SolvaPayCallToolResult,
} from './types'

export interface BuildPayableHandlerContext {
  /** SolvaPay product ref the tool is protected against. */
  product: string
  /**
   * Builds the full `BootstrapPayload`. Still accepted on the context
   * for intent-tool reuse, but NO LONGER consumed by the payable
   * branch: merchant paywall / nudge responses are text-only now. A
   * future intent-tool helper may re-use this hook; leaving it on the
   * type preserves compat for direct callers (`registerPayableTool`).
   *
   * @deprecated No longer called by `buildPayableHandler`. Kept on the
   * context for backwards compatibility with callers that pass it
   * through a bound helper (e.g. `registerPayable`).
   */
  buildBootstrap?: BuildBootstrapPayloadFn
  /**
   * Override customer-ref extraction. Defaults to the MCP adapter's
   * behavior (reads `extra.http.authInfo.extra.customer_ref`, falling
   * back to the SDK v1 flat `extra.authInfo`).
   */
  getCustomerRef?: (
    args: Record<string, unknown>,
    extra?: McpToolExtra,
  ) => string | Promise<string>
  /**
   * Registered tool name, forwarded onto `PaywallMetadata` so usage
   * events are attributable to a tool.
   */
  toolName?: string
  /**
   * SDK-only free-tool allowance. When set, the paywall kernel counts
   * against this free meter instead of the plan meter.
   */
  freeLimit?: FreeLimit
  /**
   * The recovery tools the server registers (the `account` tool's views,
   * `activate_plan`). Refusal and nudge text names only these. Set by
   * `createSolvaPayMcpServer`; unset, the text names no tool.
   */
  recoveryTools?: RecoveryTools
}

/**
 * Merchant handler contract: `(args, ctx) => ctx.respond(data, options?)`.
 * `buildPayableHandler` unwraps the returned `ResponseResult` envelope
 * into the adapter-facing `SolvaPayCallToolResult`.
 */
type MerchantHandler<TArgs, TResult> = (
  args: TArgs,
  ctx: ResponseContext,
) => Promise<ResponseResult<TResult>>

/**
 * Build a paywall-protected MCP tool handler. Returned function is a
 * `(args, extra) => Promise<SolvaPayCallToolResult>` that any MCP
 * adapter can register directly.
 *
 * The handler:
 *  1. Builds a `ResponseContext` from the pre-check `LimitResponseWithPlan`
 *     and passes it as the second arg to the merchant handler.
 *  2. Routes the call through `solvaPay.payable({ product }).mcp(wrappedBusinessLogic)`.
 *  3. Detects paywall results via `isPaywallStructuredContent` and
 *     ships them verbatim — the adapter's `formatGate` already
 *     produced the clean `{ isError: false, content[0].text =
 *     gate.message, structuredContent = gate }` shape.
 *  4. Unwraps the merchant's `ResponseResult` envelope into the
 *     terminal `SolvaPayCallToolResult`: applies `options.text` /
 *     `options.nudge` (as a text suffix) and flushes `ctx.emit(...)`
 *     blocks into `content[]`.
 *  5. Silently ignores `options.units` (V1 billing stays at one usage
 *     unit per call; credit debit = units × plan.creditsPerUnit).
 */
export function buildPayableHandler<TArgs extends Record<string, unknown>, TResult>(
  solvaPay: SolvaPay,
  ctx: BuildPayableHandlerContext,
  handler: MerchantHandler<TArgs, TResult>,
): (args: Record<string, unknown>, extra?: McpToolExtra) => Promise<SolvaPayCallToolResult> {
  const { product, getCustomerRef, toolName, freeLimit, recoveryTools } = ctx

  // The business logic passed to `.mcp(...)` is called by
  // `paywall.protect` with `(args, handlerContext)`. We close over
  // `solvaPay` + `product` to construct the merchant-facing
  // `ResponseContext` and invoke the merchant handler.
  const wrappedBusinessLogic = async (
    args: Record<string, unknown>,
    handlerContext?: ProtectHandlerContext,
  ): Promise<ResponseResult<TResult>> => {
    const limits: LimitResponseWithPlan | null = handlerContext?.limits ?? null
    const customerRef = handlerContext?.customerRef ?? ''

    const { ctx: responseCtx } = buildResponseContext({
      customerRef,
      limits,
      product,
      solvaPay,
      ...(freeLimit ? { freeLimit } : {}),
    })

    return handler(args as TArgs, responseCtx)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const protectedHandler = solvaPay
    .payable({
      product,
      getCustomerRef,
      ...(toolName ? { toolName } : {}),
      ...(freeLimit ? { freeLimit } : {}),
      ...(recoveryTools ? { recoveryTools } : {}),
    })
    .mcp(wrappedBusinessLogic as any)

  return async (
    args: Record<string, unknown>,
    extra?: McpToolExtra,
  ): Promise<SolvaPayCallToolResult> => {
    const result = (await protectedHandler(args, extra)) as
      | PaywallToolResult
      | SolvaPayCallToolResult

    // ——————————————————————————————————————————————————————————————
    // Paywall branch — text-only.
    // ——————————————————————————————————————————————————————————————
    //
    // `McpAdapter.formatGate` already delivers the clean shape
    // (`isError: false`, `content[0].text = gate.message`,
    // `structuredContent = gate`). The server's state engine —
    // `classifyPaywallState` + `buildGateMessage` — produced a
    // narration that names the recovery tool (`account` /
    // `activate_plan`) and inlines `checkoutUrl` for
    // terminal-only hosts. We ship the result verbatim.
    //
    // `_meta.ui` is intentionally not stamped: merchant payable-tool
    // descriptors no longer advertise `_meta.ui.resourceUri`, so
    // hosts never open an uninvited iframe for a successful data
    // tool (the original "empty MCP App" complaint). The widget
    // iframe is reserved for the three SolvaPay intent tools.
    if (isPaywallStructuredContent(result.structuredContent)) {
      return {
        ...(result as SolvaPayCallToolResult),
        isError: false,
        structuredContent: result.structuredContent as unknown as Record<string, unknown>,
      }
    }

    // ——————————————————————————————————————————————————————————————
    // Error branch — non-paywall errors (thrown `Error`, formatError
    // output) pass through untouched. `structuredContent` here is the
    // adapter's error payload, not a `ResponseResult` envelope.
    // ——————————————————————————————————————————————————————————————
    if (result.isError) {
      return result as SolvaPayCallToolResult
    }

    // ——————————————————————————————————————————————————————————————
    // Success branch — unwrap the `ResponseResult` envelope.
    // ——————————————————————————————————————————————————————————————
    //
    // `assertResponseResult` enforces the invariant that merchants
    // returned via `ctx.respond(...)`. If a handler bypassed the
    // TypeScript contract and returned a raw value, the assertion
    // throws a merchant-actionable error pointing at the fix.
    const envelope = assertResponseResult(result.structuredContent)
    return unwrapResponseEnvelope(result as SolvaPayCallToolResult, envelope, recoveryTools)
  }
}

/**
 * Apply `options.text` / `options.nudge` overlays and flush queued
 * `ctx.emit(...)` blocks into the terminal response. Called only when
 * the merchant returned a `ResponseResult` envelope.
 *
 * Text-only nudge: when `options.nudge` is present, the nudge message
 * is appended to `content[0].text` as a plain-text suffix and also
 * emitted as an embedded `resource` block so it survives on hosts
 * that drop text when `structuredContent` is present. No
 * `structuredContent` switch, no widget route — merchant data stays
 * on `structuredContent` unchanged. The fallback nudge copy from
 * `buildNudgeMessage` is used when `options.nudge.message` is absent.
 * A trailing JSON text block is appended only when a narration exists
 * (`options.text` or a nudge mixed into the primary text) and
 * `dataInText` is not `false`. Pure `ctx.respond(data)` stays a single
 * text block.
 */
async function unwrapResponseEnvelope(
  adapterResult: SolvaPayCallToolResult,
  envelope: ResponseResult<unknown>,
  recoveryTools: RecoveryTools | undefined,
): Promise<SolvaPayCallToolResult> {
  const { data, options, emittedBlocks, limits } = envelope
  const textOverride = options?.text
  const nudge = options?.nudge

  // `content[0].text` — narrator override via `options.text`, otherwise
  // the existing JSON-serialised merchant data. V1.1 may introduce a
  // merchant-data narrator; V1 keeps the current behaviour.
  const baseText =
    typeof textOverride === 'string' ? textOverride : JSON.stringify(data)

  // Append the nudge copy as a text suffix. Prefer the merchant-
  // supplied `nudge.message`; fall back to `buildNudgeMessage` for an
  // opinionated default that names a recovery tool. Separator is a
  // double newline so terminal hosts render cleanly against the
  // merchant data above.
  let primaryText = baseText
  let nudgeText: string | undefined
  if (nudge) {
    const creditBased = creditSignals(limits ?? null).isCreditBased
    const fallbackKind =
      nudge.kind === 'low-balance' && creditBased ? 'topup_required' : 'upgrade_required'
    nudgeText =
      nudge.message && nudge.message.length > 0
        ? nudge.message
        : buildNudgeMessage({ kind: fallbackKind }, limits ?? null, recoveryTools)
    primaryText = baseText.length > 0 ? `${baseText}\n\n${nudgeText}` : nudgeText
  }

  const content: SolvaPayCallToolResult['content'] = [
    ...((emittedBlocks ?? []) as SolvaPayCallToolResult['content']),
    { type: 'text', text: primaryText },
    ...((typeof textOverride === 'string' || nudgeText !== undefined) &&
    options?.dataInText !== false
      ? [{ type: 'text' as const, text: JSON.stringify(data) }]
      : []),
    ...(nudgeText !== undefined
      ? [
          {
            type: 'resource' as const,
            resource: {
              uri: 'solvapay://nudge',
              mimeType: 'text/plain',
              text: nudgeText,
            },
          },
        ]
      : []),
  ]

  // `options.units` is intentionally ignored — V1 billing stays at one
  // usage unit per call; credit debit = units × plan.creditsPerUnit.

  const existingMeta =
    typeof adapterResult._meta === 'object' && adapterResult._meta !== null
      ? (adapterResult._meta as Record<string, unknown>)
      : {}

  return {
    ...adapterResult,
    content,
    structuredContent: data as Record<string, unknown>,
    ...(Object.keys(existingMeta).length > 0 ? { _meta: existingMeta } : {}),
  }
}

// Keep the `BootstrapPayload` type in the symbol table of this module so
// consumers that only import the handler don't have to pull the types
// entry point separately.
export type { BootstrapPayload }
