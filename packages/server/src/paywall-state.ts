/**
 * Pure state engine that classifies a `LimitResponseWithPlan` into a
 * recovery-tool-specific `PaywallState`, and produces the human-readable
 * gate / nudge message templates the MCP transport ships as
 * `content[0].text` on gate/nudge responses.
 *
 * This module has no UI dependencies — it's framework-neutral so
 * `@solvapay/server`, `@solvapay/mcp-core`, and any HTTP adapter can
 * reuse the classification + copy. The text-only paywall design puts
 * the full narration (including a clickable `checkoutUrl` for
 * terminal-first hosts) on `gate.message`, and names exactly one
 * primary recovery tool so LLMs chain naturally toward it.
 */

import { creditsToDisplayMinorUnits, minorUnitsPerMajor } from '@solvapay/core'
import type {
  PaywallNextAction,
  LimitResponseWithPlan,
  PaywallStructuredContent,
  RecoveryTools,
} from './types'

/**
 * How long a checkout session URL stays valid. Stated inline in gate
 * copy so a pasted transcript link is not treated as durable. Do not
 * extend this TTL — the session id is a guardless bearer credential.
 */
export const CHECKOUT_SESSION_TTL_MINUTES = 15

/**
 * Discriminated union describing which recovery path the customer
 * needs. Every state maps to exactly one primary recovery tool except
 * `reactivation_required`, which surfaces two alternatives (rare).
 */
export type PaywallState =
  | { kind: 'activation_required' }
  | { kind: 'topup_required' }
  | { kind: 'upgrade_required' }
  | { kind: 'limit_reached' }
  | { kind: 'reactivation_required' }

export type CreditSignals = {
  creditBalance?: number
  creditsPerCall?: number
  shortfallCredits?: number
  remainingCalls?: number
  isCreditBased: boolean
}

/**
 * Coalesce the two credit-balance channels and derive shortfall /
 * remaining-call counts. Nested `balance` wins when present.
 */
export function creditSignals(limits: LimitResponseWithPlan | null): CreditSignals {
  if (!limits) return { isCreditBased: false }
  const creditBalance = limits.balance?.creditBalance ?? limits.creditBalance
  const creditsPerCall = limits.balance?.creditsPerUnit ?? limits.creditsPerUnit
  const isCreditBased = creditBalance !== undefined || creditsPerCall !== undefined
  const shortfallCredits =
    creditBalance !== undefined && creditsPerCall !== undefined
      ? Math.max(0, creditsPerCall - creditBalance)
      : undefined
  let remainingCalls: number | undefined
  if (limits.balance?.remainingUnits !== undefined) {
    remainingCalls = limits.balance.remainingUnits
  } else if (creditBalance !== undefined && creditsPerCall !== undefined && creditsPerCall > 0) {
    remainingCalls = Math.floor(creditBalance / creditsPerCall)
  } else if (limits.remaining >= 0) {
    remainingCalls = limits.remaining
  }
  return { creditBalance, creditsPerCall, shortfallCredits, remainingCalls, isCreditBased }
}

export function nextActionFor(state: PaywallState): PaywallNextAction {
  switch (state.kind) {
    case 'activation_required':
      return 'activate'
    case 'topup_required':
      return 'topup'
    case 'upgrade_required':
    case 'limit_reached':
      return 'checkout'
    case 'reactivation_required':
      return 'account'
  }
}

function activePlanRefOf(limits: LimitResponseWithPlan): string | undefined {
  const ref = limits.planRef ?? limits.plan
  return ref && ref.length > 0 ? ref : undefined
}

/**
 * Classify a `LimitResponseWithPlan` (or `null` on degraded paths) into
 * a `PaywallState`. Pure — safe to call multiple times per request.
 *
 * Precedence:
 *  1. `activationRequired` / `paywallReason === 'activation_required'`.
 *  2. `paywallReason === 'limit_reached'` — free-allowance exhaustion
 *     (no purchaseRef / planRef) must not fall through to upgrade_required.
 *  3. `paywallReason === 'topup_required'` — backend stays authoritative
 *     for credit-based denials (same rule as Managed MCP).
 *  3. Authoritative `needsTopUp` flag from `decideLimit`.
 *  4. Credit-field presence + a real shortfall (`balance < cost`).
 *  5. Active purchase / plan at included cap → `limit_reached`.
 *  6. Floor: never `upgrade_required` when credit fields or a purchase
 *     are present. Everything else → `upgrade_required`.
 *
 * `reactivation_required` is deferred — it needs a distinct backend
 * signal which isn't emitted yet. Kept in the type so downstream code
 * compiles against the full discriminated union.
 */
export function classifyPaywallState(limits: LimitResponseWithPlan | null): PaywallState {
  if (!limits) return { kind: 'upgrade_required' }

  if (limits.activationRequired === true || limits.paywallReason === 'activation_required') {
    return { kind: 'activation_required' }
  }

  if (limits.paywallReason === 'limit_reached') {
    return { kind: 'limit_reached' }
  }

  if (limits.paywallReason === 'topup_required') {
    return { kind: 'topup_required' }
  }

  if (limits.needsTopUp === true) {
    return { kind: 'topup_required' }
  }

  const signals = creditSignals(limits)
  if (signals.isCreditBased) {
    if (
      signals.creditBalance !== undefined &&
      signals.creditsPerCall !== undefined &&
      signals.creditBalance < signals.creditsPerCall
    ) {
      return { kind: 'topup_required' }
    }
    if (signals.creditBalance === 0) return { kind: 'topup_required' }
    if (signals.creditsPerCall === undefined && limits.remaining === 0) {
      return { kind: 'topup_required' }
    }
  }

  const activeRef = activePlanRefOf(limits)
  if ((limits.purchaseRef || activeRef) && limits.remaining <= 0) {
    return { kind: 'limit_reached' }
  }

  if (signals.isCreditBased) return { kind: 'topup_required' }
  if (limits.purchaseRef) return { kind: 'limit_reached' }

  return { kind: 'upgrade_required' }
}

function formatMinor(amountMinor: number, currency: string): string {
  const divisor = minorUnitsPerMajor(currency)
  const major = amountMinor / divisor
  const fractionDigits = divisor === 1 ? 0 : 2
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(major)
  } catch {
    return `${currency.toUpperCase()} ${
      divisor === 1 ? String(Math.round(major)) : major.toFixed(2)
    }`
  }
}

function formatCredits(value: number): string {
  return value.toLocaleString('en-US')
}

function formatCreditsWithMoney(credits: number, gate: PaywallStructuredContent): string {
  const amount = formatCredits(credits)
  const peg = gate.creditsPerMinorUnit
  const currency = gate.currency
  const rate = gate.displayExchangeRate
  if (peg && peg > 0 && currency && rate != null && rate > 0) {
    const minor = creditsToDisplayMinorUnits({
      credits,
      creditsPerMinorUnit: peg,
      displayExchangeRate: rate,
      displayCurrency: currency,
    })
    if (minor != null) {
      return `${amount} credits (~${formatMinor(minor, currency)})`
    }
  }
  return `${amount} credits`
}

function isFreeMeter(name: string | undefined): boolean {
  return typeof name === 'string' && name.startsWith('free-')
}

function meterLabel(gate: PaywallStructuredContent): string {
  if (!gate.meterName) return 'units'
  return gate.meterName.replace(/[_-]/g, ' ')
}

function namedCheckoutMarkdown(url: string, label = 'Open checkout'): string {
  return `[${label}](${url})`
}

/** Escape markdown link-label delimiters — plan names are provider-authored. */
export function linkLabel(name: string): string {
  return name.replace(/([[\]])/g, '\\$1')
}

export function planLadder(gate: PaywallStructuredContent): string | null {
  const linkable = (gate.plans ?? [])
    .filter(p => typeof p.checkoutUrl === 'string' && p.checkoutUrl.length > 0)
    .filter(p => p.reference !== gate.planRef)
    .sort((a, b) => a.price - b.price)
    .slice(0, 4)
  if (linkable.length === 0) return null
  const links = linkable
    .map(p => `[${linkLabel(p.name ?? p.reference)}](${p.checkoutUrl})`)
    .join(' · ')
  return `${links} (first link used closes the rest; links expire in ${CHECKOUT_SESSION_TTL_MINUTES} minutes)`
}

const VIEWER_TOOL = 'account'

type ViewerView = 'checkout' | 'account' | 'topup'

/**
 * Said when a refusal carries no checkout link and the server has no tool to
 * get one. It gives no retry advice: a refusal the handler makes itself comes
 * back the same on every call.
 */
const NO_LINK = 'No checkout link came with this refusal.'

/** "call the `account` tool with view: '…'", or null when the server has no such view. */
function viewer(tools: RecoveryTools | undefined, view: ViewerView): string | null {
  return tools?.views?.includes(view)
    ? `call the \`${VIEWER_TOOL}\` tool with view: '${view}'`
    : null
}

function capitalise(text: string): string {
  return text.replace(/^c/, 'C')
}

function recoverClause(
  url: string | null,
  verb: string,
  call: string | null,
  linkLabel = 'Open checkout',
): string {
  if (url) {
    const link = `${namedCheckoutMarkdown(url, linkLabel)} to ${verb} (expires in ${CHECKOUT_SESSION_TTL_MINUTES} minutes)`
    return call ? ` ${link}, or ${call}.` : ` ${link}.`
  }
  return call ? ` ${capitalise(call)}.` : ` ${NO_LINK}`
}

/** " Call the `account` tool with view: 'account' for usage and recovery.", or nothing. */
function accountLine(tools: RecoveryTools | undefined): string {
  const call = viewer(tools, 'account')
  return call ? ` ${capitalise(call)} for usage and recovery.` : ''
}

function hasActivePlan(gate: PaywallStructuredContent): boolean {
  return Boolean(gate.purchaseRef || (gate.planRef && gate.planRef.length > 0))
}

function autoRechargeDisabled(gate: PaywallStructuredContent): boolean {
  return gate.autoRecharge?.enabled === false
}

/**
 * Produce the terminal-friendly gate message. Inlines `gate.checkoutUrl`
 * when present so terminal-only MCP hosts (Claude Code, CLI clients) can
 * open a browser directly, and states the 15-minute session lifetime
 * inline: the URL is a bearer credential, not a durable link.
 *
 * Names a recovery tool (the `account` viewer with a `view`, or
 * `activate_plan`) only when `tools` says the server registers it: the
 * SDK's MCP server passes its tools; a plain `payable.mcp` server, which has
 * none of them, gets text that names no tool.
 *
 * Kept as a pure string so the adapter layer can concatenate it with
 * an optional narrator prefix without parsing structured copy.
 */
export function buildGateMessage(
  state: PaywallState,
  gate: PaywallStructuredContent,
  tools?: RecoveryTools,
): string {
  const url = gate.checkoutUrl && gate.checkoutUrl.length > 0 ? gate.checkoutUrl : null
  const ladder = planLadder(gate)
  const checkout = viewer(tools, 'checkout')

  switch (state.kind) {
    case 'limit_reached': {
      const included = gate.included
      if (isFreeMeter(gate.meterName)) {
        const total = included?.total
        const usedLine =
          total !== undefined
            ? `You've used all ${total} ${meterLabel(gate)} for this period.`
            : `You've used all ${meterLabel(gate)} for this period.`
        const switchLine = ladder
          ? ` Pick a plan to keep going: ${ladder}.${accountLine(tools)}`
          : recoverClause(url, 'keep going', checkout)
        return `${usedLine}${switchLine}`
      }
      const price =
        gate.unitPriceMinor != null && gate.currency
          ? formatMinor(gate.unitPriceMinor, gate.currency)
          : null
      const usedLine = included
        ? `You've used ${included.used} of ${included.total} included ${meterLabel(gate)} this period.`
        : `You've reached the included usage for this period.`
      const nextLine = price ? ` The next call is ${price}.` : ''
      const planName = gate.planName ?? 'This plan'
      const antiTrap =
        gate.creditBalance !== undefined &&
        gate.creditBalance > 0 &&
        (gate.creditsPerCall === undefined || gate.creditsPerCall === 0)
          ? ` Adding credits will not help, because ${planName} does not spend them.`
          : ''
      const switchLine = ladder
        ? ` Or switch plan: ${ladder}.${accountLine(tools)}`
        : recoverClause(url, 'continue', checkout)
      return `${usedLine}${nextLine}${antiTrap}${switchLine}`
    }
    case 'activation_required': {
      const activate = tools?.activatePlan ? ' Or call `activate_plan` with a `planRef`.' : ''
      return `Your plan needs activation.${recoverClause(url, 'activate', checkout)}${activate}`
    }
    case 'topup_required': {
      const balance = gate.creditBalance
      const cost = gate.creditsPerCall
      const shortfall = gate.shortfallCredits
      let lead: string
      if (balance !== undefined && cost !== undefined && shortfall !== undefined) {
        lead = `Out of credits for this call. Balance ${formatCreditsWithMoney(balance, gate)}; this call costs ${formatCreditsWithMoney(cost, gate)} — ${formatCredits(shortfall)} short.`
      } else {
        lead = 'Included usage is exhausted.'
      }
      const topup = recoverClause(url, 'add credits', viewer(tools, 'topup'), 'Add credits')
      const account = viewer(tools, 'account')
      const auto = autoRechargeDisabled(gate)
        ? account
          ? ` Auto-recharge is off — ${account} to turn it on and avoid this next time.`
          : ' Auto-recharge is off — turn it on to avoid this next time.'
        : ''
      // A customer who already holds a plan does not need to be asked whether
      // they want to keep paying, and there is no session behind a plain
      // plan-switch pointer for the model to link. Only a customer with no
      // plan needs to be told that picking one is the way in.
      const switchLine = ladder
        ? ` Or switch plan: ${ladder}.`
        : hasActivePlan(gate) || !checkout
          ? ''
          : ` Or ${checkout} to pick a plan.`
      return `${lead}${topup}${auto}${switchLine}`
    }
    case 'upgrade_required': {
      if (ladder) {
        // The ladder already states the expiry.
        const orCheckout = checkout ? `, or ${checkout}` : ''
        return `You don't have an active plan for this tool. Pick a plan to use this tool: ${ladder}${orCheckout}.${accountLine(tools)}`
      }
      return `You don't have an active plan for this tool.${recoverClause(url, 'pick a plan', checkout)}`
    }
    case 'reactivation_required': {
      const lead = 'Your previous plan is no longer active.'
      const account = viewer(tools, 'account')
      if (account && checkout) {
        return `${lead} ${capitalise(account)} to reactivate it, or ${checkout} to pick a new plan.`
      }
      if (account) {
        const pick = url
          ? ` Or ${namedCheckoutMarkdown(url)} to pick a new plan (expires in ${CHECKOUT_SESSION_TTL_MINUTES} minutes).`
          : ''
        return `${lead} ${capitalise(account)} to reactivate it.${pick}`
      }
      return `${lead}${recoverClause(url, 'pick a new plan', checkout)}`
    }
  }
}

/**
 * Low-balance / approaching-cap nudge copy used as a plain text suffix
 * on a successful merchant response (no `structuredContent` switch, no
 * view switch). Mirrors the `buildGateMessage` surface so nudges feel
 * like a softer version of the same text-only nudge path.
 *
 * Receives the `PaywallState` the classifier would have produced if
 * the customer had tripped the gate. `upgrade_required`,
 * `limit_reached`, and `topup_required` are the kinds that currently
 * produce nudge copy; the others are no-ops (shouldn't happen —
 * nudges only fire on successful calls).
 */
export function buildNudgeMessage(
  state: PaywallState,
  limits: LimitResponseWithPlan | null,
  tools?: RecoveryTools,
): string {
  const url = limits?.checkoutUrl && limits.checkoutUrl.length > 0 ? limits.checkoutUrl : null
  const visit = url ? namedCheckoutMarkdown(url) : null
  // " Call the `account` tool with view: '…' <tail>, or [Open checkout](…).",
  // the link alone when the server has no such view, or nothing.
  const act = (view: ViewerView, tail: string): string => {
    const call = viewer(tools, view)
    if (call) return ` ${capitalise(call)} ${tail}${visit ? `, or ${visit}` : ''}.`
    return visit ? ` ${visit} ${tail}.` : ''
  }
  const signals = creditSignals(limits)
  const remaining = signals.remainingCalls
  const kind =
    state.kind === 'topup_required' && limits && !signals.isCreditBased
      ? 'limit_reached'
      : state.kind

  switch (kind) {
    case 'topup_required':
      if (remaining === 0) {
        return `Heads up — 0 calls left — the next call needs a top-up.${act('topup', 'to add more')}`
      }
      return `Heads up — running low on credits.${act('topup', 'to add more')}`
    case 'upgrade_required':
    case 'limit_reached':
      if (remaining === 0) {
        return `Heads up — 0 calls left — the next call needs a top-up.${act('checkout', 'for more headroom')}`
      }
      return `Heads up — approaching your plan's limit this period.${act('checkout', 'for more headroom')}`
    case 'activation_required':
      if (tools?.activatePlan) {
        return `Heads up — this plan still needs activation. Call the \`activate_plan\` tool with a \`planRef\`${visit ? `, or ${visit}` : ''}.`
      }
      return `Heads up — this plan still needs activation.${visit ? ` ${visit} to activate it.` : ''}`
    case 'reactivation_required':
      return `Heads up — your plan is no longer active.${act('account', 'to reactivate it')}`
  }
}
