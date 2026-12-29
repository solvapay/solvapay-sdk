/**
 * SolvaPay API Client Type Definitions
 *
 * Types related to the SolvaPay API client and backend communication.
 */

import type { TaxIdType } from '@solvapay/core'
import type { components, operations } from './generated'

/** SDK purchase row. Generated from the OpenAPI `SdkPurchaseResponse` schema. */
export type PurchaseInfo = components['schemas']['SdkPurchaseResponse']

export type AttachBusinessDetailsParams = {
  paymentIntentId: string
} & components['schemas']['BusinessDetailsDto']

export type AttachBusinessDetailsResult = components['schemas']['AttachBusinessDetailsResponse']

export type UsageMeterType = 'requests' | 'tokens'
export type CheckLimitsRequest = components['schemas']['CheckLimitRequest']

/**
 * Per-customer cap declared in code on a `registerFree` tool. Not a
 * registered `Meter` — the name must match `/^free-[a-z0-9-]+$/`.
 *
 * Derived from `CheckLimitRequest.freeAllowance`. nestjs-zod omits
 * nested `required`, so OpenAPI marks every property optional; the
 * object schema only treats `windowDays` as optional.
 */
type GeneratedFreeAllowance = NonNullable<CheckLimitsRequest['freeAllowance']>
export type FreeLimit = Required<Omit<GeneratedFreeAllowance, 'windowDays'>> &
  Pick<GeneratedFreeAllowance, 'windowDays'>

true satisfies FreeLimit extends GeneratedFreeAllowance ? true : never

/**
 * `LimitResponse` plus a deprecated SDK-only `plan` alias.
 *
 * The backend `LimitResponse` carries the `onExceed` outcome flags
 * (`overage` / `needsTopUp`, resolved by `decideLimit`), so they flow
 * through from `generated.ts`. `overage` rides the allow path
 * (`withinLimits: true`) so a protected handler can read it from
 * `decision.limits`; `needsTopUp` accompanies a gate outcome.
 *
 * Read `planRef` for the active plan. `plan` is never populated by the
 * backend — it remains optional so older fixtures and callers still type-check.
 */
export type LimitResponseWithPlan = components['schemas']['LimitResponse'] & {
  /** @deprecated Never populated by the backend. Read `planRef` instead. */
  plan?: string
}

type GeneratedTaxIdType = NonNullable<components['schemas']['BusinessDetailsDto']['taxIdType']>
type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never

/**
 * Fails to compile if `@solvapay/core`'s `TaxIdType` drifts from the
 * generated `BusinessDetailsDto.taxIdType` union. `core` cannot import
 * `generated.ts`, so this is where parity is enforced.
 */
true satisfies AssertEqual<TaxIdType, GeneratedTaxIdType>

/**
 * Extended CustomerResponse with proper field mapping
 *
 * Note: The backend API returns purchases as SdkPurchaseResponse objects.
 */
export type CustomerResponseMapped = {
  customerRef: string
  email?: string
  name?: string
  externalRef?: string
  /** For a SolvaPay account's customer, its pairwise reference at your business, `ppl_…`. */
  principalRef?: string
  plan?: string
  purchases?: PurchaseInfo[]
}

export type OneTimePurchaseInfo = components['schemas']['OneTimePurchaseInfo']

/**
 * Result from processing a payment intent.
 *
 * Derived from the generated `/v1/sdk/payment-intents/{id}/process` 200
 * response. The `succeeded` branches further discriminate on `type` so
 * consumers can route to recurring vs one-time handling without guarding
 * against `purchase === undefined`. A bare `{ status: 'succeeded' }` is
 * returned when the webhook race means the backend can't yet enrich the
 * response with the created purchase — callers should fall back to
 * refetching.
 *
 * `failed` and `cancelled` are returned when the Stripe PaymentIntent is
 * in a terminal non-success state and are routed to `onError` by
 * `reconcilePayment`. `timeout` carries a retry hint and is routed to
 * the timeout branch.
 */
export type ProcessPaymentResult =
  operations['PaymentIntentSdkController_processPaymentIntent']['responses']['200']['content']['application/json']

type ProcessPaymentStatus = ProcessPaymentResult['status']
true satisfies AssertEqual<
  ProcessPaymentStatus,
  'succeeded' | 'processing' | 'timeout' | 'failed' | 'cancelled'
>

/**
 * Result from processing a credit-topup payment intent.
 *
 * Narrower projection of {@link ProcessPaymentResult} — topups don't
 * create a `PurchaseInfo` row (they book a `TOPUP` credit transaction
 * via the webhook handler), so the `type: 'recurring' | 'one-time'`
 * branches are stripped. The remaining four statuses match the
 * backend's `/sdk/payment-intents/:id/process` response verbatim and
 * are what the SDK's `processTopupPayment` exposes to `TopupForm`.
 *
 * `succeeded` means the backend observed the PI reach succeeded; the
 * backend books the credit before it flips the PI status. `timeout` carries a
 * soft retry hint; `failed` / `cancelled` route to the error branch.
 *
 * `creditsAdded` is the wallet delta observed by the backend helper's
 * post-process balance poll (`processTopupPaymentIntentCore`). When
 * present, the React side bumps `balance.adjustBalance(creditsAdded)`
 * for an instant optimistic UI before the deterministic
 * `refetchPurchase()` lands. Absent when the helper's poll budget
 * exhausted (rare — the webhook was genuinely stalled) OR when the
 * baseline capture failed (legacy `SolvaPayClient` adapters without
 * `getCustomerBalance`); callers fall back to refetch-only.
 */
export type TopupProcessResult =
  | { status: 'succeeded'; creditsAdded?: number }
  | { status: 'processing' }
  | { status: 'timeout'; message?: string }
  | { status: 'failed' }
  | { status: 'cancelled' }

export type ActivatePlanResult = components['schemas']['ActivatePlanResponseDto']

/**
 * SDK-facing payment-method projection returned by
 * `GET /v1/sdk/payment-method?customerRef=...`.
 *
 * Derived from the generated operation response so any backend shape
 * change propagates through a single `npm run generate:types` run. The
 * inline `oneOf` schema on the backend controller translates to a clean
 * `{ kind: 'card', ... } | { kind: 'none' }` discriminated union here.
 */
export type PaymentMethodInfo =
  operations['PaymentMethodSdkController_getPaymentMethod']['responses']['200']['content']['application/json']

export type AutoRechargeStatus = components['schemas']['AutoRechargeConfigDto']['status']

/**
 * Stored auto-recharge config. `display` is an SDK-side merge of the
 * sibling `AutoRechargeGetResponse.display` block so consumers can read
 * formatted amounts off the config object.
 */
export type AutoRechargeConfig = components['schemas']['AutoRechargeConfigDto'] & {
  display?: components['schemas']['AutoRechargeDisplayDto']
}

export type AutoRechargeDisplayBlock = components['schemas']['AutoRechargeDisplayDto']

export type CreditDisplayBlock = components['schemas']['CustomerBalanceDisplayDto']

export type AutoRechargeInput = Omit<
  components['schemas']['PutAutoRechargeSdkDto'],
  'customerRef' | 'customerEmail' | 'customerName' | 'deferSetupIntent'
>

/** PUT /sdk/auto-recharge — input plus request-only flags. */
export type SaveAutoRechargeInput = Omit<
  components['schemas']['PutAutoRechargeSdkDto'],
  'customerRef' | 'customerEmail' | 'customerName'
>

export type AutoRechargeResponse = components['schemas']['AutoRechargeGetResponse']

export type SaveAutoRechargeResponse = components['schemas']['SaveAutoRechargeResponse']

/**
 * SDK-facing merchant identity (source: GET /v1/sdk/merchant).
 */
export type SdkMerchantResponse = components['schemas']['SdkMerchantResponseDto']

/** An invoice (source: the `/v1/sdk/invoices` routes and the `invoice.*` webhooks). */
export type SdkInvoice = components['schemas']['SdkInvoiceResponse']

/** A payment recorded on an invoice. */
export type SdkInvoicePayment = components['schemas']['SdkInvoicePayment']

/** A page of invoices, newest first. */
export type SdkInvoiceList = components['schemas']['SdkInvoiceListResponse']

/** The body of `createInvoice`. */
export type CreateInvoiceRequest = components['schemas']['UpsertInvoiceDto']

/**
 * The filters and page of `listInvoices`. `overdue: true` lists the invoices
 * still outstanding after their due date, oldest due date first.
 */
export type ListInvoicesQuery = Omit<
  NonNullable<operations['listInvoices']['parameters']['query']>,
  'overdue'
> & { overdue?: boolean }

/** The body of `recordInvoicePayment`. */
export type RecordInvoicePaymentRequest = components['schemas']['RecordInvoicePaymentDto']

/** The invoice after a payment, the payment, and whether this call recorded it. */
export type RecordInvoicePaymentResult = components['schemas']['SdkInvoicePaymentResponse']

/** The body of `markInvoiceIssued`: the number and id the books gave the invoice. */
export type MarkInvoiceIssuedRequest = components['schemas']['IssueInvoiceDto']

/** The body of `reverseInvoicePayment`: why the payment no longer counts. */
export type ReverseInvoicePaymentRequest = components['schemas']['ReverseInvoicePaymentDto']

/** The invoice after a reversal, the payment, and whether this call reversed it. */
export type ReverseInvoicePaymentResult = components['schemas']['SdkInvoicePaymentReversalResponse']

/** A payment SolvaPay takes for an invoice, from start to settled or failed. */
export type SdkInvoiceAttempt = components['schemas']['SdkInvoiceAttempt']

/** The body of `createInvoiceAttempt`. */
export type CreateInvoiceAttemptRequest = components['schemas']['CreateInvoiceAttemptDto']

/** A reminder you are about to send, or sent, about an invoice. */
export type SdkInvoiceReminder = components['schemas']['SdkInvoiceReminder']

/** The body of `createInvoiceReminder`. */
export type CreateInvoiceReminderRequest = components['schemas']['CreateInvoiceReminderDto']

/** The body of `markInvoiceReminderSent`. */
export type MarkInvoiceReminderSentRequest = components['schemas']['MarkInvoiceReminderSentDto']

/** The invoice after a change to a reminder, and the reminder. */
export type InvoiceReminderResult = components['schemas']['SdkInvoiceReminderResponse']

/** The body of `pauseInvoiceChasing`: why, and for how long, no reminder should go out. */
export type PauseInvoiceChasingRequest = components['schemas']['PauseInvoiceChasingDto']

/**
 * SDK-facing platform config (source: GET /v1/sdk/platform-config).
 *
 * Environment-aware platform values resolved against the authenticated
 * provider. Primary consumer today is the MCP checkout app, which uses
 * `stripePublishableKey` to boot Stripe.js for a CSP probe before a
 * PaymentIntent exists.
 */
export type SdkPlatformConfigResponse = components['schemas']['SdkPlatformConfigResponseDto']

/** SDK-facing product projection. Sourced from the existing OpenAPI spec. */
export type SdkProductResponse = components['schemas']['SdkProductResponse']

export type CreditDebitSkipReason = components['schemas']['CreditDebitSkippedResponse']['reason']

export type CreditDebitResult =
  | components['schemas']['CreditDebitSuccessResponse']
  | components['schemas']['CreditDebitSkippedResponse']

/**
 * When `debited: true` and `autoRecharge.triggered: true`, the server initiated
 * an off-session charge — credits are booked asynchronously via webhook, not inline.
 */
export type CreditDebitSuccess = components['schemas']['CreditDebitSuccessResponse']

export type TrackUsageRequest = Omit<
  Partial<components['schemas']['CreateUsageRequest']>,
  'customerRef' | 'metadata'
> & {
  customerRef: string
  metadata?: Record<string, unknown>
}

export type TrackUsageResponse = components['schemas']['UsageRecordResponse']

export interface TrackUsageBulkRequest {
  events: TrackUsageRequest[]
}

export type TrackUsageBulkResponse = components['schemas']['BulkUsageResponse']

export type AssignCreditsRequest = components['schemas']['GrantCustomerCreditsRequest'] & {
  customerRef: string
  idempotencyKey?: string
}

export type AssignCreditsResponse = components['schemas']['GrantCustomerCreditsResponse']

export type McpBootstrapPlanInput = NonNullable<
  components['schemas']['McpBootstrapDto']['plans']
>[number]

export type ToolPlanMappingInput = NonNullable<
  components['schemas']['McpBootstrapDto']['tools']
>[number]

export type McpBootstrapRequest = components['schemas']['McpBootstrapDto']

export type McpToolPlanMappingInput = NonNullable<
  components['schemas']['ConfigureMcpPlansDto']['toolMapping']
>[number]

export type McpBootstrapResponse = components['schemas']['McpBootstrapResult']

export type ConfigureMcpPlansRequest = components['schemas']['ConfigureMcpPlansDto']

export type ConfigureMcpPlansResponse = components['schemas']['ConfigureMcpPlansResult']

export type CreditActivityType = components['schemas']['CreditActivityEntryDto']['type']

/**
 * One account-wide credit ledger row from `GET /v1/sdk/credits/activity`.
 * Seven fields only — amounts are credit units, not money.
 */
export type CreditActivityEntry = components['schemas']['CreditActivityEntryDto']

export type CreditActivityResult = components['schemas']['CreditActivityResponseDto']

/**
 * Settled `get_history` / `useHistory` payload. Charges are product-scoped
 * purchases; credit activity is account-wide. History is not on bootstrap —
 * `checkPurchaseCore` only returns `status === 'active'`.
 */
export interface GetHistoryResult {
  charges: PurchaseInfo[]
  creditActivity: CreditActivityResult
}

/**
 * SolvaPay API Client Interface
 *
 * This interface defines the contract for communicating with the SolvaPay backend.
 * Uses auto-generated types from the OpenAPI specification.
 * You can provide your own implementation or use the default createSolvaPayClient().
 */
export interface SolvaPayClient {
  // POST: /v1/sdk/limits
  checkLimits(params: CheckLimitsRequest): Promise<LimitResponseWithPlan>

  // POST: /v1/sdk/usages
  trackUsage(params: TrackUsageRequest): Promise<TrackUsageResponse>

  // POST: /v1/sdk/usages/bulk
  trackUsageBulk?(params: TrackUsageBulkRequest): Promise<TrackUsageBulkResponse>

  // POST: /v1/sdk/customers
  createCustomer?(
    params: components['schemas']['CreateCustomerRequest'],
  ): Promise<{ customerRef: string }>

  /**
   * PATCH: /v1/sdk/customers/{customerRef}
   * Update mutable customer fields. Used by `ensureCustomer` to backfill
   * `externalRef` on an existing email-matched customer, and exposed
   * directly for integrators who need it.
   */
  updateCustomer?(
    customerRef: string,
    params: components['schemas']['UpdateCustomerRequest'],
  ): Promise<{ customerRef: string }>

  // GET: /v1/sdk/customers/{reference} or /v1/sdk/customers?externalRef=|principalRef=|email=
  getCustomer(params: {
    customerRef?: string
    externalRef?: string
    /**
     * A SolvaPay account's pairwise reference at your business, `ppl_…`: the
     * `principal` an agent's token carries (`principalRef` on a verified agent).
     */
    principalRef?: string
    email?: string
  }): Promise<CustomerResponseMapped>

  // POST: /v1/sdk/customers/{customerRef}/credits
  assignCredits?(params: AssignCreditsRequest): Promise<AssignCreditsResponse>

  /**
   * SDK-facing merchant identity (GET /v1/sdk/merchant).
   * Returns the subset of provider fields safe for browser consumption —
   * used by `<MandateText>`, `<CheckoutSummary>`, and trust signals.
   */
  getMerchant?(): Promise<SdkMerchantResponse>

  /**
   * POST /v1/sdk/invoices: creates an invoice, or updates the one with the same
   * `externalRef` while it is open or partially paid. An invoice without
   * `externalRef` needs an `idempotencyKey`. SolvaPay sends the payer nothing:
   * send them the invoice's `pageUrl`, where they can read and pay it.
   */
  createInvoice?(params: CreateInvoiceRequest & { idempotencyKey?: string }): Promise<SdkInvoice>

  /** GET /v1/sdk/invoices: your invoices, newest first, optionally filtered. */
  listInvoices?(params?: ListInvoicesQuery): Promise<SdkInvoiceList>

  /** GET /v1/sdk/invoices/{ref}: one invoice. */
  getInvoice?(params: { ref: string }): Promise<SdkInvoice>

  /**
   * POST /v1/sdk/invoices/{ref}/issued: your books gave an invoice that started at
   * a checkout or through the API its id and number. Reporting the same values
   * again changes nothing; other values are refused.
   */
  markInvoiceIssued?(params: MarkInvoiceIssuedRequest & { ref: string }): Promise<SdkInvoice>

  /** POST /v1/sdk/invoices/{ref}/viewed: the payer opened the invoice in your app. */
  markInvoiceViewed?(params: { ref: string }): Promise<SdkInvoice>

  /**
   * POST /v1/sdk/invoices/{ref}/cancel: cancels an invoice. Cancelling one again
   * changes nothing. Refused with a 409 when it is paid (`invoice_paid`) or a bank
   * payment is on its way (`invoice_payment_in_flight`).
   */
  cancelInvoice?(params: { ref: string }): Promise<SdkInvoice>

  /**
   * POST /v1/sdk/invoices/{ref}/payments: records a payment made outside
   * SolvaPay, such as a bank transfer seen in the books. The same `evidence.ref`
   * twice records it once: the second call answers `recorded: false`. A payment
   * without `evidence` needs an `idempotencyKey`, which works the same way.
   */
  recordInvoicePayment?(
    params: RecordInvoicePaymentRequest & { ref: string; idempotencyKey?: string },
  ): Promise<RecordInvoicePaymentResult>

  /**
   * POST /v1/sdk/invoices/{ref}/payments/{paymentRef}/reverse: takes back a payment
   * you recorded, for example one entered with the wrong amount. It stays on the
   * invoice, marked, and no longer counts, so a paid invoice can be open again. A
   * payment SolvaPay took is refused with a 409 `invoice_payment_not_reversible`.
   */
  reverseInvoicePayment?(
    params: ReverseInvoicePaymentRequest & { ref: string; paymentRef: string },
  ): Promise<ReverseInvoicePaymentResult>

  /**
   * POST /v1/sdk/invoices/{ref}/attempts: starts a bank payment for what remains.
   * Send the payer to `redirectUrl`. An invoice has one attempt at a time: starting
   * again returns the one in progress. Sandbox only for now; a live key is refused
   * with a 409 `bank_payment_unavailable`.
   */
  createInvoiceAttempt?(
    params: CreateInvoiceAttemptRequest & { ref: string },
  ): Promise<SdkInvoiceAttempt>

  /**
   * GET /v1/sdk/invoices/{ref}/attempts/{attemptRef}: how a payment attempt stands.
   * `processing` means the bank accepted it; the invoice is paid only once it is
   * `succeeded`.
   */
  getInvoiceAttempt?(params: { ref: string; attemptRef: string }): Promise<SdkInvoiceAttempt>

  /**
   * POST /v1/sdk/invoices/{ref}/reminders: reserves a reminder before you send it
   * yourself; SolvaPay sends the payer nothing. Refused with a 409 when it should
   * not go out, for example because the invoice is paid, reminders are paused, or
   * one was sent in the last 24 hours. Send your message only when the reminder is
   * `reserved`, then call `markInvoiceReminderSent`, or `releaseInvoiceReminder`
   * if it did not go out. With `sentAt`, records one that already went out.
   */
  createInvoiceReminder?(
    params: CreateInvoiceReminderRequest & { ref: string; idempotencyKey: string },
  ): Promise<InvoiceReminderResult>

  /** POST /v1/sdk/invoices/{ref}/reminders/{reminderRef}/sent: your reminder went out. */
  markInvoiceReminderSent?(
    params: MarkInvoiceReminderSentRequest & { ref: string; reminderRef: string },
  ): Promise<InvoiceReminderResult>

  /**
   * POST /v1/sdk/invoices/{ref}/reminders/{reminderRef}/release: gives up a reserved
   * reminder that was not sent, so another can be reserved.
   */
  releaseInvoiceReminder?(params: {
    ref: string
    reminderRef: string
  }): Promise<InvoiceReminderResult>

  /**
   * POST /v1/sdk/invoices/{ref}/pause-chasing: puts reminders on hold, for example
   * during a dispute: none can be reserved until the pause ends. It ends by itself
   * after `until`, or when you call `resumeInvoiceChasing`. The payer can still pay.
   */
  pauseInvoiceChasing?(params: PauseInvoiceChasingRequest & { ref: string }): Promise<SdkInvoice>

  /** POST /v1/sdk/invoices/{ref}/resume-chasing: ends the pause. */
  resumeInvoiceChasing?(params: { ref: string }): Promise<SdkInvoice>

  /**
   * SDK-facing platform config (GET /v1/sdk/platform-config).
   * Returns environment-aware browser-safe values (resolved sandbox/live
   * against the authenticated provider). Primary consumer today is the
   * MCP checkout app, which uses `stripePublishableKey` to boot Stripe.js
   * for a CSP probe before a PaymentIntent exists.
   */
  getPlatformConfig?(): Promise<SdkPlatformConfigResponse>

  // GET: /v1/sdk/products/{productRef}
  getProduct?(productRef: string): Promise<SdkProductResponse>

  // Management methods

  // GET: /v1/sdk/products
  listProducts?(): Promise<components['schemas']['SdkProductResponse'][]>

  // POST: /v1/sdk/products
  createProduct?(
    params: components['schemas']['CreateProductRequest'],
  ): Promise<components['schemas']['SdkProductResponse']>

  // POST: /v1/sdk/products/mcp/bootstrap
  bootstrapMcpProduct?(params: McpBootstrapRequest): Promise<McpBootstrapResponse>

  // PUT: /v1/sdk/products/{productRef}/mcp/plans
  configureMcpPlans?(
    productRef: string,
    params: ConfigureMcpPlansRequest,
  ): Promise<ConfigureMcpPlansResponse>

  // PUT: /v1/sdk/products/{productRef}
  updateProduct?(
    productRef: string,
    params: components['schemas']['UpdateProductRequest'],
  ): Promise<components['schemas']['SdkProductResponse']>

  // DELETE: /v1/sdk/products/{productRef}
  deleteProduct?(productRef: string): Promise<void>

  // POST: /v1/sdk/products/{productRef}/clone
  cloneProduct?(
    productRef: string,
    overrides?: components['schemas']['CloneProductDto'],
  ): Promise<components['schemas']['SdkProductResponse']>

  // GET: /v1/sdk/products/{productRef}/plans
  listPlans?(productRef: string): Promise<components['schemas']['Plan'][]>

  // POST: /v1/sdk/products/{productRef}/plans
  createPlan?(
    params: components['schemas']['CreatePlanRequest'] & { productRef: string },
  ): Promise<components['schemas']['Plan']>

  // PUT: /v1/sdk/products/{productRef}/plans/{planRef}
  updatePlan?(
    productRef: string,
    planRef: string,
    params: components['schemas']['UpdatePlanRequest'],
  ): Promise<components['schemas']['Plan']>

  // DELETE: /v1/sdk/products/{productRef}/plans/{planRef}
  deletePlan?(productRef: string, planRef: string): Promise<void>

  // POST: /v1/sdk/payment-intents
  createPaymentIntent?(
    params: Omit<components['schemas']['CreatePaymentIntentDto'], 'purpose'> & {
      purpose?: components['schemas']['CreatePaymentIntentDto']['purpose']
      idempotencyKey?: string
    },
  ): Promise<components['schemas']['SdkPaymentIntentResponse']>

  // POST: /v1/sdk/payment-intents (purpose: credit_topup)
  createTopupPaymentIntent?(
    params: Pick<
      components['schemas']['CreatePaymentIntentDto'],
      'customerRef' | 'amount' | 'currency' | 'description' | 'autoRecharge'
    > & {
      currency: string
      amount: number
      idempotencyKey?: string
      autoRecharge?: AutoRechargeInput
    },
  ): Promise<components['schemas']['SdkPaymentIntentResponse']>

  // GET: /v1/sdk/purchases/{purchaseRef}
  getPurchase?(params: {
    purchaseRef: string
  }): Promise<components['schemas']['SdkPurchaseResponse']>

  // POST: /v1/sdk/purchases/{purchaseRef}/cancel
  cancelPurchase?(
    params: components['schemas']['CancelPurchaseRequest'] & {
      purchaseRef: string
    },
  ): Promise<PurchaseInfo>

  // POST: /v1/sdk/purchases/{purchaseRef}/reactivate
  reactivatePurchase?(params: { purchaseRef: string }): Promise<PurchaseInfo>

  // POST: /v1/sdk/payment-intents/{paymentIntentId}/process
  // `productRef` is optional because credit-topup PIs (no product) are
  // processed through the same route — the backend controller ignores
  // the body entirely and drives off the PI id + authenticated provider.
  processPaymentIntent?(
    params: components['schemas']['ProcessPaymentIntentDto'] & {
      paymentIntentId: string
    },
  ): Promise<ProcessPaymentResult>

  // POST: /v1/sdk/payment-intents/{paymentIntentId}/business-details
  attachBusinessDetails?(params: AttachBusinessDetailsParams): Promise<AttachBusinessDetailsResult>

  // POST: /v1/sdk/user-info
  getUserInfo?(params: {
    customerRef: string
    productRef: string
  }): Promise<components['schemas']['UserInfoResponse']>

  // GET: /v1/sdk/customers/:customerRef/credits
  getCustomerBalance?(params: {
    customerRef: string
  }): Promise<components['schemas']['CustomerBalanceResponse']>

  // POST: /v1/sdk/checkout-sessions
  createCheckoutSession(
    params: operations['CheckoutSessionSdkController_createCheckoutSession']['requestBody']['content']['application/json'],
  ): Promise<components['schemas']['CreateCheckoutSessionResponse']>

  // POST: /v1/sdk/customers/customer-sessions
  createCustomerSession(
    params: components['schemas']['CreateCustomerSessionRequest'],
  ): Promise<components['schemas']['CreateCustomerSessionResponse']>

  // POST: /v1/sdk/activate
  activatePlan?(params: components['schemas']['ActivatePlanDto']): Promise<ActivatePlanResult>

  // GET: /v1/sdk/payment-method?customerRef=...
  getPaymentMethod?(params: { customerRef: string }): Promise<PaymentMethodInfo>

  // GET: /v1/sdk/purchases?customerRef=&productRef=
  listPurchases?(params: {
    customerRef?: string
    productRef?: string
    status?:
      | 'pending'
      | 'active'
      | 'trialing'
      | 'past_due'
      | 'cancelled'
      | 'expired'
      | 'suspended'
      | 'refunded'
    includeFree?: boolean
  }): Promise<{ purchases: PurchaseInfo[] }>

  // GET: /v1/sdk/credits/activity?customerRef=&limit=
  getCreditActivity?(params: { customerRef: string; limit?: number }): Promise<CreditActivityResult>

  // GET: /v1/sdk/auto-recharge?customerRef=...
  getAutoRecharge?(params: { customerRef: string }): Promise<AutoRechargeResponse>

  // PUT: /v1/sdk/auto-recharge
  saveAutoRecharge?(
    params: SaveAutoRechargeInput & { customerRef: string },
  ): Promise<SaveAutoRechargeResponse>

  // DELETE: /v1/sdk/auto-recharge?customerRef=...
  disableAutoRecharge?(params: {
    customerRef: string
  }): Promise<components['schemas']['DisableAutoRechargeResponse']>
}
