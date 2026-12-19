/**
 * Paywall Type Definitions
 *
 * Types related to paywall protection, limits, and gating functionality.
 */

import type { components } from './generated'
import type { FreeLimit, LimitResponseWithPlan } from './client'

export type LimitPlanSummary = components['schemas']['LimitPlanItemDto']
export type LimitActivationBalance = components['schemas']['LimitBalanceDto']
export type LimitActivationProduct = components['schemas']['LimitProductBriefDto']
export type LimitAutoRechargeDto = components['schemas']['LimitAutoRechargeDto']

type BackendPaywallReason = NonNullable<components['schemas']['LimitResponse']['paywallReason']>

/**
 * All paywall reasons the SDK recognises: every backend `paywallReason`
 * plus the three SDK-only classifier kinds. Derived from a shared tuple
 * so the Zod mirror in `paywall-schema.ts` cannot drift.
 */
export const PAYWALL_REASONS = [
  'activation_required',
  'topup_required',
  'payment_required',
  'upgrade_required',
  'limit_reached',
  'reactivation_required',
] as const

export type PaywallReason = (typeof PAYWALL_REASONS)[number]

/**
 * Fails to compile if the backend adds a `paywallReason` the SDK tuple
 * does not cover.
 */
true satisfies [BackendPaywallReason] extends [PaywallReason] ? true : never

export const PAYWALL_NEXT_ACTIONS = ['topup', 'checkout', 'activate', 'account'] as const
export type PaywallNextAction = (typeof PAYWALL_NEXT_ACTIONS)[number]

/**
 * Arguments passed to protected handlers
 */
export interface PaywallArgs {
  [key: string]: unknown
  auth?: { customer_ref?: string }
}

/**
 * Metadata for configuring paywall protection
 */
export interface PaywallMetadata {
  product?: string
  /** Meter to charge against (defaults to `requests`). */
  meterName?: string
  /**
   * @deprecated Use `meterName`. Still accepted as an alias of the meter name.
   */
  usageType?: string
  /**
   * Tool or handler name recorded on usage events so consumption is
   * attributable. Set by `registerPayable` / `buildPayableHandler`.
   */
  toolName?: string
  /**
   * SDK-only free-tool allowance. When set, `decide()` sends this as
   * `freeAllowance` and checks the free meter rather than `meterName`. A call
   * the plan allows is still recorded on `meterName` (or `requests`).
   */
  freeLimit?: FreeLimit
  /**
   * The recovery tools the MCP server registers, so refusal and nudge text
   * names only tools that exist. Set by the SDK's MCP server; unset, the
   * text names no tool.
   */
  recoveryTools?: RecoveryTools
}

/**
 * The SolvaPay recovery tools an MCP server registers. `views` are the
 * `account` tool's views it accepts; `activatePlan` is whether it registers
 * `activate_plan`. Refusal and nudge text names a tool only when it is here.
 */
export interface RecoveryTools {
  views?: ReadonlyArray<'checkout' | 'account' | 'topup'>
  activatePlan?: boolean
}

/**
 * Structured content for paywall errors (MCP structuredContent and manual handling).
 */
/**
 * Fields shared by every `PaywallStructuredContent` kind so a text-only
 * host can recover from a gate without a second tool call. Every field
 * other than `kind` / `product` / `checkoutUrl` / `message` is omitted
 * when the backend did not send it — never defaulted.
 */
export type PaywallGateRecoveryFields = {
  /** Active plan reference from `limits.planRef` (falls back to deprecated `plan`). */
  planRef?: string
  /** Display name of the active or default plan. */
  planName?: string
  /** Product plans from `checkLimits` (activation already had this). */
  plans?: LimitPlanSummary[]
  /** Meter the gated call was charged against. */
  meterName?: string
  /** Per-unit charge of the active plan, in minor currency units. */
  unitPriceMinor?: number
  /** ISO 4217 currency for `unitPriceMinor`. */
  currency?: string
  /**
   * Included-usage counters. Omitted when `freeUnits` is absent or `0`
   * (the unlimited sentinel) so we never emit misleading zeros.
   */
  included?: {
    total: number
    used: number
    remaining: number
  }
  /** Prepaid credit balance, coalesced from nested or top-level fields. */
  creditBalance?: number
  /**
   * `PaywallState.kind` — same vocabulary as the classifier, not a third enum.
   * `upgrade_required` / `reactivation_required` are SDK-only. The
   * backend's `paywallReason` covers `activation_required` /
   * `topup_required` / `payment_required` / `limit_reached`.
   */
  reason?: PaywallReason
  /** Single primary recovery the agent should take. */
  nextAction?: PaywallNextAction
  /**
   * Credits deducted per call. Named `creditsPerCall` on purpose:
   * `balance.creditsPerUnit` is credits, but `plans[].creditsPerUnit`
   * is a deprecated alias for `perUnitChargeMinor` (minor currency units).
   */
  creditsPerCall?: number
  /** `max(0, creditsPerCall - creditBalance)` when both are known. */
  shortfallCredits?: number
  /** How many calls the current allowance or wallet still covers. */
  remainingCalls?: number
  /** Credits per minor currency unit, from the limits balance peg. */
  creditsPerMinorUnit?: number
  /** USD → display-currency rate used with `creditsPerMinorUnit`. */
  displayExchangeRate?: number
  /** Active purchase reference when the customer already holds a purchase. */
  purchaseRef?: string
  /** Purchase/plan status when the backend sent one. */
  planStatus?: string
  /** Per-provider auto-recharge snapshot. Omitted when unknown. */
  autoRecharge?: LimitAutoRechargeDto
  /** Global destinations. Per-plan URLs stay on `plans[].checkoutUrl`. */
  links?: { topup?: string; checkout?: string; manage?: string }
}

export type PaywallStructuredContent =
  | ({
      kind: 'payment_required'
      /** Product ref from paywall metadata (or env default) */
      product: string
      checkoutUrl: string
      message: string
      /**
       * Quota balance at the moment the paywall tripped. Optional so
       * older server versions (pre-balance-on-payment_required) stay
       * compatible; the React `PaywallNotice.Message` prefers this
       * structured data over the raw `message` when available.
       */
      balance?: LimitActivationBalance
      /** Rich product context from checkLimits (name, ref, provider slug/id) */
      productDetails?: LimitActivationProduct
    } & PaywallGateRecoveryFields)
  | ({
      kind: 'activation_required'
      /** Product ref from paywall metadata (or env default) */
      product: string
      message: string
      /**
       * Best URL for completing purchase or confirmation; mirrors confirmationUrl when present.
       */
      checkoutUrl: string
      confirmationUrl?: string
      balance?: LimitActivationBalance
      /** Rich product context from checkLimits (name, ref, provider slug/id) */
      productDetails?: LimitActivationProduct
    } & PaywallGateRecoveryFields)

/**
 * MCP tool result with optional paywall information — structural copy
 * of `PaywallToolResult` from `@solvapay/mcp` kept here to avoid a
 * build-time circular dependency between `@solvapay/server` and
 * `@solvapay/mcp`. Keep in lockstep — a snapshot test in
 * `@solvapay/mcp` guards the shape.
 */
export interface PaywallToolResult {
  content?: Array<{
    type: 'text' | 'image' | 'resource'
    text?: string
    data?: string
    mimeType?: string
  }>
  isError?: boolean
  structuredContent?: PaywallStructuredContent | Record<string, unknown>
  _meta?: Record<string, unknown>
}

/**
 * Runtime type guard for `PaywallStructuredContent`.
 *
 * Used by the MCP registration layer to detect paywall-shaped tool results
 * coming out of `.mcp()` so it knows whether to attach the `_meta.ui`
 * envelope that tells MCP hosts which UI resource to open.
 *
 * @since 1.0.9
 */
export function isPaywallStructuredContent(value: unknown): value is PaywallStructuredContent {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false
  }
  const kind = (value as { kind?: unknown }).kind
  return kind === 'payment_required' || kind === 'activation_required'
}

/**
 * Discriminated union returned from `paywall.decide(args, metadata)` that
 * surfaces the pre-check outcome as data instead of an exception.
 *
 * Replaces the throw-based `PaywallError` control flow adapters previously
 * relied on: `allow` carries the resolved customer ref + fresh
 * `LimitResponseWithPlan` so the handler can run, while `gate` carries the
 * ready-to-serialise `PaywallStructuredContent` so the adapter's
 * `formatGate` can emit the transport-specific paywall response.
 *
 * The `args` field on `allow` is the same shape passed in — threaded
 * through so callers can hand it directly to the handler without having
 * to hold onto a reference across the call.
 *
 * @since 1.1.0
 */
export type PaywallDecision<T> =
  | {
      outcome: 'allow'
      args: T
      limits: LimitResponseWithPlan
      customerRef: string
      /**
       * Set when access is granted past the included cap and the usage
       * is paid from prepaid credits (`onExceed: draw_credits`). Absent on a
       * plain allow. Derived from `limits`; not new wire data.
       */
      consequence?: 'overage'
      /**
       * Id minted by `decide()` and reused by `runAllow()` so success /
       * fail tracking shares one idempotency key with the decision.
       */
      requestId: string
    }
  | {
      outcome: 'gate'
      gate: PaywallStructuredContent
      /**
       * The `LimitResponseWithPlan` consulted when the gate tripped. May
       * be `null` on degraded paths that couldn't produce a fresh
       * response (defensive — normal flow always populates this).
       */
      limits: LimitResponseWithPlan | null
      customerRef: string
      requestId: string
    }
