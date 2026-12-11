# @solvapay/server changelog

## 2.14.1

### Patch Changes

- 3d76436: Security: the API client now percent-encodes every reference it puts into a path, and refuses empty references and any reference with a `.` or `..` piece (split on `/` and `\`) with a `SolvaPayError` (`code: 'invalid_argument'`) before sending. A piece also counts when written as `%2e`, with tabs or newlines inside, or followed by `;`, `?` or `#` (`%2e%2e`, `..;`, `..?x`), which an upstream that decodes the path once would read as `..` too. Some product, plan and payment intent methods inserted the reference unencoded, so a reference from an untrusted source, such as a payment intent ID sent by the browser, could reach a different SolvaPay API endpoint with your secret key.

## 2.14.0

### Minor Changes

- ef1058b: The payment intent's id is now `intentId`, as the platform names it. `processorPaymentId` is gone from the API (`SdkPaymentIntentResponse`, `SdkPaymentIntentListItem` and the `{intentId}` path parameter of `/process` and `/business-details`), from what `createPaymentIntentCore` and `createTopupPaymentIntentCore` return, and from `PaymentIntentResult`, `TopupPaymentResult`, `useCheckout` and `useTopup` in `@solvapay/react`. The `create_payment_intent` MCP tool answers `intentId` too. Read `intentId` wherever you read `processorPaymentId`.

  The generated types also drop `statementDescriptor` from `SdkMerchantResponseDto`, as the platform no longer returns it.

### Patch Changes

- 2192cef: A paid call with no customer is now refused before SolvaPay is called. Before, the SDK sent `customerRef: "anonymous"` to the API, which has no such customer and answered 404 `Customer not found: anonymous`, so the call failed late with a 500 or an error result.
  - `decide()`, `payable.http`, `payable.next`, `payable.gate` and `payable.mcp` throw or answer 401 `identity_required` when the customer is empty or `"anonymous"`. Free allowances already did.
  - `payable.http` and `payable.next` now answer `identity_required` with 401, not 500. This also changes the status free allowances got.
  - `registerPayable` refuses a call with no signed-in customer the way `registerFree` does: `Unauthorized`, 401, `customer_ref missing from MCP auth context`.
  - The `get_user_info`, upgrade and manage-account virtual tools return `identity required` instead of calling the API for `"anonymous"`.

  A test or stub client that relied on calls with no customer reaching the handler now gets the 401.

- 85e3c61: A paywall request id always ends in nine random characters, drawn from Web Crypto as the Go and Python SDKs draw theirs. Now and then it had fewer: `Math.random().toString(36)` can come out short.
- d361c25: `createSolvaPay` no longer logs paywall debug output by default. Debug logging is on only when `SOLVAPAY_DEBUG` is `"true"`, the same rule the API client and `SolvaPayPaywall` already followed. Before, an unset `SOLVAPAY_DEBUG` turned it on for the paywall that `createSolvaPay` builds. Set `SOLVAPAY_DEBUG=true` to keep the logs.

  Customer lookups and retries that fail and are worked around (a failed lookup by `externalRef`, a failed lookup or retry after a create conflict, a failed `externalRef` backfill) now always print a `console.warn`, so turning debug off can't hide them.

- cc8653a: Node scripts, CLIs and jobs now exit after a customer lookup. The customer-lookup cache's cleanup timer no longer keeps the process alive.

## 2.13.0

### Minor Changes

- 28b14f5: `CustomerWebhookObject` gains an optional `externalRef` (`string | null`): your own ID for the customer, now sent on `customer.*` webhook events.

### Patch Changes

- 00ba50d: The generated API types follow the platform's spec, which now matches what the API accepts: `timestamp` on a usage event (`CreateUsageRequest`, and each event in `BulkCreateUsageRequest`) is optional; the API stamps the event when it is left out.

## 2.12.1

### Patch Changes

- b03ef76: The generated API types follow the platform: a product (`SdkProductResponse`, from `getProduct`, `listProducts`, `createProduct`, `updateProduct`, `cloneProduct` and the MCP bootstrap) no longer has `balance` or `totalTransactions`. The platform stopped writing them in March 2026 and now drops them; merchant revenue lives in the SolvaPay Console's Financials.

## 2.12.0

### Minor Changes

- a2e2f9f: `@solvapay/server/fetch` now serves every route the `@solvapay/react` components call. New handlers: `processTopupPayment`, `attachBusinessDetails`, `getAutoRecharge` / `saveAutoRecharge` / `disableAutoRecharge`, `getUsage` and `checkLimits`, so `useUsage`, `useLimits`, auto-recharge and top-up completion work on a fetch backend. `solvapayRoutes()` serves them all at React's default paths (`/api/check-purchase`, `/api/list-plans`, …; `basePath` to move them), answering 404 for other paths and 405 with `Allow` for the wrong method.

  `attachBusinessDetailsCore` now requires a verified user and attaches the details to that user's customer; a `customerRef` in the request body is no longer trusted.

- 0874abe: `payable.http()`, `payable.next()` and `payable.gate()` no longer trust the caller to name the customer. Without `getCustomerRef`:
  - `Authorization: Bearer` is trusted only when `verifyBearerToken` verifies it (`SOLVAPAY_JWT_SECRET`, `SOLVAPAY_JWKS_URL`, Supabase, or a gateway you opt into). The adapters no longer fall back to the `'test-jwt-secret'` key, `http://localhost:3000` issuer or `test-client-id` audience, which let anyone sign a token for any customer. A token nothing can verify gets a 401.
  - `x-customer-ref` is trusted only with `SOLVAPAY_AUTH_TRUST_GATEWAY=true`; sent without it, the request gets a 401.
  - `payable.next()` no longer charges an unidentified request to a shared `demo_user` customer: it is anonymous.
  - A verified token's subject is always looked up by `externalRef` (new `ensureCustomerForUser`), never used as a customer ref, even when it starts with `cus_`.

  If you relied on `x-customer-ref`, pass `getCustomerRef` with the user from your own auth. `AdapterUtils.extractFromJWT` now needs a secret (`options.secret` or `OAUTH_JWKS_SECRET`) and is deprecated.

- 74dbdb7: `cancelPurchaseCore` and `reactivatePurchaseCore` now act only on the caller's own purchase. They used to cancel or reactivate any purchase reference they were given, without a verified user on the web routes, and for any signed-in customer through the MCP widget's `set_renewal` tool. They now resolve the verified user's customer, fetch the purchase (`GET /v1/sdk/purchases/{purchaseRef}`, the new `apiClient.getPurchase`), and answer `403 Forbidden` ("This purchase belongs to another customer") when it isn't theirs, or `401` with no verified user.
- f2b03e5: The route helpers (`checkPurchaseCore`, `syncCustomerCore` and the routes built on them) always look the caller's user up by `externalRef`. Before, a user id starting with `cus_` was used as that customer, so a user whose id was `cus_<someone>` acted for them.

  Server code that already knows the customer marks the request with the new `withCustomerRef(request, customerRef)`; the helpers then act for that customer as `ensureCustomer` does. `@solvapay/mcp-core`'s `buildSolvaPayRequest` marks the requests the widget tools build with the signed-in `customer_ref`, so MCP servers need no change.

- 5960ef4: Route helpers now trust a bearer token only after verifying it. `getAuthenticatedUserCore` (behind every `@solvapay/server` route helper, the `@solvapay/server/fetch` handlers and the `@solvapay/next` helpers) and `getUserEmailFromRequest` / `getUserNameFromRequest` used to read an unverified JWT's `sub`, email and name when no `SOLVAPAY_JWT_SECRET` / `SUPABASE_JWT_SECRET` was set, so anyone could name another user. A token is now verified by the new `verifyBearerToken` from `@solvapay/auth`:
  - HS256 with `SOLVAPAY_JWT_SECRET` or `SUPABASE_JWT_SECRET`, as before;
  - ES256/RS256 against `SOLVAPAY_JWKS_URL`, or Supabase's JWKS derived from `SUPABASE_URL` (set automatically in Supabase Edge Functions);
  - or, only when you opt in with `SOLVAPAY_AUTH_TRUST_GATEWAY=true`, a gateway that verified it already (Supabase Edge with `verify_jwt = true`).

  With none of these, the routes answer `401` with a message naming the three options. `SOLVAPAY_AUTH_STRICT=true` now forbids gateway trust. The `@solvapay/server/fetch` handlers also drop a client-sent `x-user-id` header: they have no middleware in front of them, so identity comes from the verified token alone.

  **Action needed** if your routes ran without a JWT secret: on Supabase Edge, nothing for projects on asymmetric signing keys; otherwise set `SOLVAPAY_JWT_SECRET`, `SOLVAPAY_JWKS_URL`, or `SOLVAPAY_AUTH_TRUST_GATEWAY=true`.

- 80b8b65: Every error the server SDK raises on a known path now carries a stable `code` (and the API's `status`), matching the Python SDK, so callers can branch on `error.code` instead of the message:
  - An API failure is coded with the API's own `code` when its JSON body has one, else `http_<status>`; a body that is not JSON is `non_json_response`.
  - A missing product ref is `missing_product`; a missing secret key is `missing_secret`.
  - A customer creation conflict the SDK cannot resolve is now a `SolvaPayError` coded `customer_conflict`, with status 409 (it was a plain `Error`).

  `createSolvaPayClient` has `cancelPurchase` again (`POST /v1/sdk/purchases/{purchaseRef}/cancel`). It went missing in 2.10.0, so `cancelPurchaseCore` and the MCP widget's `set_renewal` cancel answered 500 "Cancel purchase method not available on SDK client". `attachBusinessDetails` again returns the API's answer as is and names itself when it fails (it had been reporting "Cancel purchase failed").

- 261a5a7: `verifyWebhook` (Node and edge) refuses an empty secret with `error.code` `webhook_secret_missing` (`WEBHOOK_ERROR_CODES.secret`), before it reads the signature. HMAC accepts a zero-length key, so with an unset secret the Node verifier accepted any event signed with an empty key, and the edge verifier threw an uncoded `DataError`. If your webhook endpoint now fails every delivery with this code, set its signing secret (`whsec_…`).
- 267440c: `verifyWebhook` (Node and edge) now fails with a stable `error.code` you can branch on: `webhook_signature_missing`, `webhook_signature_malformed`, `webhook_timestamp_out_of_tolerance`, `webhook_signature_invalid` or `webhook_payload_invalid` (exported as `WEBHOOK_ERROR_CODES`). It takes an optional `now` to check the timestamp against. A timestamp that is not all digits (`t=123abc`) is now rejected as malformed instead of being read as `123`, and spaces around the header's parts are allowed. Messages changed slightly; branch on the code, not the message.

  The paywall message for a customer with no active plan no longer states the checkout links' expiry twice when it lists plans.

### Patch Changes

- 57026b6: The API client encodes customer and purchase references in URL paths (`getCustomer`, `getCustomerBalance`, `reactivatePurchase`); the customer reference can come from the client's `x-solvapay-customer-ref` header. The fetch handlers' CORS preflight now allows `PUT` and `DELETE`, so a cross-origin React app can save and disable auto-recharge.
- 98a315b: A call gated by the SDK's own count now says so. When the last cached unit was already used, or more parallel calls arrived than units remained, `paywall.decide()` built the gate from the limits response it had counted down, which still said units were left. The customer was told they had no active plan (`upgrade_required`, with `remainingCalls` above 0). The gate now reads `limit_reached` with `remainingCalls: 0`, like a gate from the API.
- d4e90a8: `saveAutoRechargeCore` saves auto-recharge for the verified user's customer even when the request body names another `customerRef`. It used to spread the client's input over the user's customer, so a signed-in user could change another customer's auto-recharge.
- 5aa5637: Fixes found by the conformance coverage work:
  - A customer create that fails with anything but 409 no longer leaves the user marked as attempted. The next call creates the customer instead of sending your own user id to the API as a customer ref.
  - A plan priced only in tier bands is narrated as paid, not as "requires no payment".
  - One unit of a plural meter reads in the singular: "per search", "per query", not "per searche".
  - A recurring plan with a price but no currency says how often it bills ("is billed every year") instead of "is a year".
  - `ctx.customer.plan` is read from the limits response's `planRef`, which the API sends. It was always null.
  - The ChatGPT `tools/list` bypass finds the user-agent on MCP SDK v2's `ctx.http.req`, not only on `requestInfo`.
  - An invalid `publicBaseUrl` throws a `SolvaPayError` with code `invalid_argument`.

- Updated dependencies [80b8b65]
  - @solvapay/core@1.9.0

## 2.11.0

### Minor Changes

- a90cfea: Node.js 22 or later is now required (`engines.node` is `>=22`). Node 18 and 20 are end-of-life and get no security fixes, including the 2026-10-21 Node.js security release. The SDK is now tested on Node 22, 24 and 26. On Node 22 the bundled npm 10 installs the MCP template, so the earlier advice to upgrade npm on Node 20 no longer applies.

## 2.10.1

### Patch Changes

- Updated dependencies [b3edfd8]
  - @solvapay/core@1.8.0

## 2.10.0

### Minor Changes

- 07ca69e: `GetUsageResult.used` is `number | null`. `deriveUsageSnapshot` no longer takes `used`. `PurchaseInfo.usage` is the billing period only (`periodStart`, `periodEnd`); counts come from limits.

## 2.9.0

### Minor Changes

- bd029af: Limit checks no longer return `throttled`, `needsUpgrade`, or `upgraded`. `LimitOption.onExceed` is `block` or `draw_credits`; the API still accepts `top_up` and `charge` and stores both as `draw_credits`. Rollover options are gone from the plan types; the API drops them on input. Usage on a recurring plan is paid from prepaid credits, never billed to a card: `overage` (and `consequence: 'overage'`) now means access past the included cap paid from credits. The recurring checkout mandate no longer mentions usage past the included allowance.

### Patch Changes

- 3f7c713: Plan option types match the current pricing contract. `TrialOption.onEnd` is `convert` or `cancel`. `LimitOption.onExceed` no longer includes `notify`, and `uiHint` no longer includes `soft_warning`.

## 2.8.0

### Minor Changes

- af077fe: Add `registerFree` for otherwise-free MCP tools with a per-customer cap declared in code. Tools that name the same `free-*` meter share one allowance; exhaustion emits the existing paywall gate (`paywallReason: 'limit_reached'`). Unidentified callers fail with `identity_required` instead of sharing an anonymous bucket. The scaffolder accepts a `free-capped` operation tier that emits `ctx.registerFree`.

## 2.7.0

### Minor Changes

- 124d7e2: Declare `creditsPerMinorUnit` and `displayExchangeRate` on `PaywallStructuredContentSchema`. `buildPaywallGate` has been emitting both since the credit-peg work, but the Zod schema did not list them. `registerPayableTool` registers `z.union([outputSchema, PaywallStructuredContentSchema])` as a payable tool's `outputSchema`, and the MCP server publishes it with `io: 'output'`, which emits `additionalProperties: false`. Server-side validation uses Zod, which strips undeclared keys and passed; clients that validate `structuredContent` against the published JSON Schema rejected every gated call with "structured content does not match its output schema". Any paywalled tool whose customer hit a credit shortfall failed on those clients.

## 2.6.0

### Minor Changes

- c67e78e: Stop asking an already-paying customer to switch plan on a credit shortfall, and stop minting hosted checkout sessions with a non-browsable MCP endpoint as `returnUrl`. Pass `returnUrl: null` to `createCheckoutSessionCore` to omit the field instead of falling back to the request origin.
- c67e78e: One ordered active-plan selector, invalidate the limits cache after `activate_plan`, stop double-emitting merchant JSON, and narrate every activate_plan status. Gate and account copy share one recovery vocabulary, print credit amounts next to money when the backend sends the peg, and point auto-recharge at the account portal.

## 2.5.0

### Minor Changes

- a67bb7c: Gate link honesty: thread `purpose: 'credit_topup'` through checkout session creation, label recovery links by destination (`Add credits` vs `Open checkout`), drop invented top-up presets from the narrator, and classify recovery links from `paywallReason` instead of URL substring heuristics.
- d15f9ca: Classify each SDK paywall denial honestly and name the recovery. Credit shortfalls report balance, cost and shortfall instead of "no active plan"; included-usage exhaustion reaches `limit_reached`; failed auto-upgrades keep `upgrade_required` with distinct copy. Gate messages append a named per-plan checkout ladder when the backend sends `plans[].checkoutUrl`.

  The `account` tool no longer crashes on a successful limits check (the backend never sends `plan`, and an unguarded `ref.length` threw). Tool errors now validate against the registered output schema so hosts report the real message instead of `-32602`. `attach_business_details` accepts every backend tax ID type. `already_purchased` completes activation. Top-up no longer invents a 100-credit peg when `creditsPerMinorUnit` is missing.

### Patch Changes

- 2e1b7f5: API errors now say when the response was not JSON. A `SolvaPayError` raised from a non-JSON body (an offline tunnel, a proxy error page) carries `code: 'non_json_response'`, and its message names the content type and truncates the body instead of pasting a whole HTML page. `verifyProductConfiguration` uses that code to report an unreachable `SOLVAPAY_API_BASE_URL` rather than claiming the product does not exist.

  Every client method now raises through one shared error path, so `cancelPurchase` and `reactivatePurchase` no longer emit their own bespoke 400/404 messages. Statuses are unchanged; only the message text differs.

- Updated dependencies [d15f9ca]
  - @solvapay/core@1.7.1

## 2.4.1

### Patch Changes

- 2205160: Re-export `PaywallStructuredContentSchema` from the edge bundle. `@solvapay/mcp` imports it on Cloudflare Workers, which resolve `@solvapay/server` to `dist/edge.js`; without this export `wrangler deploy` fails at bundle time.

## 2.4.0

### Minor Changes

- f994f1a: MCP server contract and paywall hardening for the account widget release.

  Seed bootstrap `limits` on the MCP bootstrap payload so clients can render remaining allowance without a second `checkLimits` call. Add `getCreditActivity` / fetch handler for account-wide credit ledger rows. Expose `reusable` on the payment-method contract so clients can tell a chargeable saved card from a one-off card on file.

  Paywall: put measured `used`/`limit` on `LimitResponse` when the backend measured a finite cap; coalesce concurrent `checkLimits` calls; send `idempotencyKey` on `trackUsage` from the `decide()` request id so retries do not double-count. Record `toolName` on usage events when the payable handler knows it.

  Accept `customerCountry`, `customerState`, and `customerPostalCode` on attach/confirm so the MCP widget owns billing country instead of Stripe PaymentElement.

- 5d37370: Make MCP gate and intent-tool results usable on text-only hosts. Default `mode` is `auto`, the paywall gate names included usage and a pasteable https checkout URL, and narrators emit plan refs so recovery no longer depends on an iframe.

### Patch Changes

- Updated dependencies [f994f1a]
  - @solvapay/core@1.7.0

## 2.3.1

### Patch Changes

- Updated dependencies [a98faa9]
  - @solvapay/core@1.6.0

## 2.3.0

### Minor Changes

- 4af6384: Surface the `/v1/sdk/limits` outcome flags (`throttled`, `overage`, `needsTopUp`, `needsUpgrade`, `upgraded`) on `checkLimits()`, `useLimits()`, and MCP `ctx.customer`. An allow decision now carries an optional `consequence` so a throttled or overage request is distinguishable from a plain allow.

  `useLimits`' `isUnlimited` now matches only the backend's `-1` sentinel. An unexpected negative is no longer treated as unlimited.

### Patch Changes

- 68410b9: Drop the retired trial `requireCard` flag from generated OpenAPI types so they match the live backend.
- e961226: Regenerate OpenAPI types from the live backend and derive public SDK aliases from those schemas instead of parallel hand-coded copies.

## 2.2.1

### Patch Changes

- a47adff: Free plans with an included allowance now count usage and label the meter correctly.

  `@solvapay/core` adds `countsUsage` (per-unit charge, tier, or limit) and `meterName`
  (per-unit charge's meter, else the first limit's meter). A free tier with a bare
  limit is not priced per unit, but it still needs a usage counter and a meter noun —
  `isMetered` on the wire was the wrong question for both.

  `planMeterName` uses the new reader, so a recurring allowance no longer renders the
  literal "units". `useAutoActivateFreePlan` no longer requires deprecated `freeUnits`
  on the plan row. Usage surfaces (`useUsage`, `getUsageCore`, plan cards) derive
  from `options[]` instead of trusting `planSnapshot.isMetered` alone.

- Updated dependencies [a47adff]
  - @solvapay/core@1.5.0

## 2.2.0

### Minor Changes

- ec9c24c: `PurchaseInfo` is now the generated `SdkPurchaseResponse`, and usage caps come from the limits endpoint.

  The purchase row the backend actually sends had drifted from the hand-written
  `PurchaseInfo` interface. Both packages now derive it from the OpenAPI schema, so
  the type matches the wire.

  The type changes below are source-breaking for anyone constructing a `PurchaseInfo`.
  `@solvapay/server` still ships them as a minor: it stays inside the 2.x line that the
  in-flight SDK alignment targets, and no integrator is pinned to the old shape yet.

  **Breaking — fields removed from the purchase row.** `planType` is gone from both
  the purchase and its `planSnapshot`; derive it from `isRecurring` and
  `planSnapshot.isMetered` instead. `planSnapshot` also drops `limit`, `meterRef`,
  `meterId`, `freeUnits`, and `creditsPerUnit` — the backend never populated them on
  this route. Read the per-unit credit rate off the plan (`usePlans`), and the cap
  off `useLimits`.

  **Breaking — fields now required.** `createdAt`, `customerRef`, `currency`,
  `amount`, and `isRecurring` are required on a purchase; `currency` and `price` are
  required on `planSnapshot`. Code that constructs a `PurchaseInfo` (test fixtures,
  stub clients, custom transports) must supply them.

  **Fixed — credit-gated plans no longer report as unlimited.** `useUsage().isUnlimited`
  was `usage.total === null`, and once the cap left the plan snapshot that was true for
  every metered plan — including pay-as-you-go, which is capped by the credit balance.
  It now reflects the backend's unlimited signal from `useLimits`, so an unknown cap is
  no longer mistaken for an absent one. `useUsage` sources `total`, `remaining`,
  `percentUsed`, and `meterRef` from the same place, which costs one cached limits
  request for metered plans. `getUsageCore` does the same server-side.

### Patch Changes

- Updated dependencies [e936ac0]
  - @solvapay/core@1.4.0

## 2.1.0

### Minor Changes

- 800f081: Plan responses now describe pricing as a composable `options[]` array plus a derived `type` label (`recurring` | `one-time` | `usage-based` | `hybrid`). Option kinds are `charge`, `billingCycle`, `limit`, `tier`, `trial`, `prepaid`, `entitlement`, `rollover`, `discount`, and the `autoAssigned` / `hidden` markers — see the option catalog at https://docs.solvapay.com/plans/overview.

  `SdkPlanResponse` drops the flat pricing fields `setupFee`, `trialDays`, `billingCycle`, `billingModel`, `creditsPerUnit`, `measures`, `meterRef`, `limit`, `rolloverUnusedUnits`, `freeUnits`, `limits`, and `hidden`; `price` is now optional and carries the derived headline amount. `SdkPlanSnapshotDto` likewise drops `planType`, `billingCycle`, `limits`, `meterRef`, `limit`, `freeUnits`, and `creditsPerUnit` in favour of a frozen `options[]`.

  Read the equivalent option off `plan.options` instead. If you annotate with `components['schemas']['SdkPlanResponse']` you will get type errors on the removed fields; if you read them off a plain `listPlans()` result they are now `undefined` rather than a compile error, so check any code that branches on `plan.billingCycle` or `plan.trialDays`.

  `checkLimits`, paywall decisions, and purchase payloads are unaffected — `LimitPlanItemDto`, `LimitResponse`, `LimitBalanceDto`, `SdkPurchaseResponse`, `UserInfoPlanDto`, and `ActivatePlanResponseDto` keep the flat fields they already returned.

- 848e235: Prefer `meterName` over the deprecated `usageType` on `payable()` options, paywall metadata, and `checkLimits`. `usageType` stays accepted as an alias and is now typed as `string` rather than `'requests' | 'tokens'`, so a custom meter name type-checks on either field.

  React copy uses the meter noun (`{unit}`) instead of generic "calls" / "messages", and `useUsage` falls back from `meterRef` to `meterId` when resolving the meter off a plan snapshot.

- 800f081: `LimitResponse` now carries the resolved `onExceed` outcome as typed flags: `throttled`, `overage`, `needsTopUp`, `needsUpgrade`, and `upgraded`. They surface on `checkLimits` results and on `decision.limits` inside a `payable()` handler, so you no longer have to infer the outcome from the surrounding fields.

  `throttled` and `overage` ride the **allow** path (`withinLimits: true`): the call is served, and your handler can degrade service or record that the usage accrued an overage charge. `needsTopUp`, `needsUpgrade`, and `upgraded` accompany a gate outcome — the first two block pending an auto-recharge top-up or a plan switch, and `upgraded` means the customer was auto-upgraded to the limit's target pricing to restore access.

- f9543de: Add `isManagedMcp` as the canonical Managed MCP product flag on SDK product responses and create/list inputs. Deprecated `isMcpPay` remains accepted and emitted for wire compatibility.
- fd41b64: Read `SOLVAPAY_PRODUCT_REF` in `payable()` / paywall and throw when no product ref is resolved, instead of falling back to `'default-product'`.
- 3a310eb: Add tiered product config validation: sync `productRef` shape checks + one-line MCP config logging, enriched OAuth DCR failure diagnostics, opt-in `verifyProductConfiguration()` on `@solvapay/server`, and `solvapay doctor` for explicit network checks (secret key, product existence, readiness).
- 12f446b: Virtual MCP tool registration now wraps generated input schemas in `z.object()` so they convert correctly under the MCP SDK v2 schema pipeline. The `zod` peer moves to `^4.2.0` and `engines.node` to `>=20` to match the rest of the MCP surface; nothing in the paywall, nudge, or checkout APIs changes.

### Patch Changes

- c6d3ddc: Fix `customer_ref` never resolving on the official MCP SDK v2, which left every authenticated tool call unauthenticated.

  SDK v2 moved the auth envelope on the tool-handler context from the flat `extra.authInfo` to `extra.http.authInfo`. The customer-ref extractors still read the v1 location, so `getCustomerRef` resolved to `null` even when the OAuth bridge had authenticated the request correctly.

  The failure was silent in most paths: intent tools returned a bootstrap payload with `customer: null`, rendering an empty "no active plan" account panel for paying customers, and `registerPayable` tools billed against `'anonymous'`. Only `create_checkout_session` failed loudly, with `customer_ref missing from MCP auth context`.

  `defaultGetCustomerRef`, the MCP paywall adapter, and the virtual-tools extractor now read `extra.http.authInfo` first and fall back to the flat `extra.authInfo` that some third-party adapters still emit. `McpToolExtra` gained a typed `http.authInfo` member.

- Updated dependencies [800f081]
- Updated dependencies [3a310eb]
  - @solvapay/core@1.3.0

## 2.0.0

### Major Changes

- dc46d8e: Replace the auto-recharge lifetime count cap (`maxRecharges` / `rechargeCount`) with an optional monthly spend cap (`maxMonthlySpendMajor` on input; `maxMonthlySpendMinor`, `monthlySpendMinor`, and `monthlySpendPeriod` on the stored config).

  **Migration for integrators**
  - Rename `AutoRechargeInput.maxRecharges` → `maxMonthlySpendMajor` (display-currency major units, same convention as `thresholdAmountMajor` / `topupAmountMajor`).
  - Read `config.maxMonthlySpendMinor`, `config.monthlySpendMinor`, and `config.monthlySpendPeriod` instead of `maxRecharges` / `rechargeCount`.
  - The cap resets each UTC calendar month; configs no longer flip to `completed` when the cap is hit — status stays `active` and charges resume next month.
  - Legacy `maxRecharges` / `rechargeCount` fields are stripped on read; no backfill is required.

### Minor Changes

- ede9365: Add business purchase support for credit top-ups: shared BusinessDetails validation in core, TopupForm.BusinessDetails/Summary primitives, attachTopupBusinessDetails server SDK method, and checkout-demo example wiring.
- 6de3d97: Surface seller VAT / tax identity in the SDK. The merchant contract now exposes optional `companyNumber`, `taxId`, and `vatNumber`, and `McpSellerDetailsCard` renders a country-smart tax-identifier row (VAT number for EU/GB, EIN/Tax ID otherwise) plus a company-number line with org-vs-tax de-duplication.

### Patch Changes

- ee15454: Restore topup-first activation for usage-based (PAYG) plans. This reverses the eager plan-step activation shipped earlier (changelog `d4183ba`): a zero-balance PAYG customer now receives `topup_required` from `activatePlan` and the active purchase only materializes after a successful top-up.
  - **`@solvapay/react`**: `useCheckoutFlow` no longer treats a PAYG plan as active at the plan step. The plan-step `activatePlan` call is expected to return `topup_required` (it creates no purchase); the flow re-activates after the top-up lands so the active purchase is created only once credits cover a unit — mirroring the `ActivationFlow` primitive's self-healing behavior.
  - **`@solvapay/server`**: the `/v1/sdk/activate` OpenAPI description in the generated types now documents the topup-first policy (usage-based plans return `topup_required` at zero balance) instead of eager activation.

- Updated dependencies [ede9365]
- Updated dependencies [985acd1]
  - @solvapay/core@1.2.0

## 1.4.0

### Minor Changes

- 853e13f: Gate payment success on real confirmation while keeping legacy Card Element APIs as deprecated compatibility shims.

  **Deprecated (`@solvapay/react`):**
  - `StripePaymentFormWrapper`, `PaymentForm.CardElement` / `PaymentFormCardElement`, and `ConfirmPaymentMode: 'card-element'` remain available but are deprecated — migrate to `PaymentForm.PaymentElement` with the Payment Element. These APIs will be removed in the next major release.
  - `errors.cardElementMissing` is restored alongside `errors.paymentElementMissing` for Card Element callers.

  **Added:**
  - `paymentIntentReturn` helpers and return-path resume in `PaymentForm` / `TopupForm`.
  - `processing` is treated as pending (not error) in `confirmPayment`, `reconcilePayment`, and backend `/process`.
  - `ConfirmPaymentResult` adds a `pending` status for async payment methods.
  - `confirmPayment` accepts optional `mode` (defaults to `'payment-element'`).

  **`@solvapay/server`:**
  - `ProcessPaymentResult` and `TopupProcessResult` include a `processing` status.

## 1.3.0

### Minor Changes

- 349777e: Auto-recharge can now be configured in the same top-up payment as the initial card charge, so integrators do not need a separate SetupIntent step before checkout.
  - **`@solvapay/react`**: `AutoRecharge` adds `deferCardSetup` and `onPendingConfig` to stage settings until payment; `useTopup`, `TopupForm`, and `createTopupPayment` accept optional `autoRecharge`; `balance.reconcileAfterUsageDebit()` starts post-debit polling without false bumps from optimistic debits alone.
  - **`@solvapay/server`**: `createTopupPaymentIntentCore` forwards optional `autoRecharge` to the SDK payment-intent API.
  - **`@solvapay/next`**: `createTopupPaymentIntent` route helper accepts the same `autoRecharge` body field.

### Patch Changes

- 349777e: Financial boundary hardening: backend `display.*` blocks are the source of truth for credit and currency rendering.
  - **`@solvapay/core`**: conversion-contract e2e extended to pin backend display formulas against the core reference.
  - **`@solvapay/react`**: `TransportBalanceResult` and `BalanceStatus` accept optional `display` from the balance API; negative `adjustBalance` schedules a grace refetch; usage demo refetches after debit.
  - **`@solvapay/server`**: `AutoRechargeConfig`, balance, and credit-debit types document backend-computed `display` blocks and `autoRecharge.triggered` as charge-initiated (not credits booked inline).

- Updated dependencies [349777e]
  - @solvapay/core@1.1.1

## 1.2.1

### Patch Changes

- 2de7fd8: Add Auth0 identity adapters across `@solvapay/auth`, `@solvapay/react`, and `@solvapay/next` (`createAuth0AuthMiddleware`), plus a `next-auth0` scaffolder template. The Next.js middleware now strips client-supplied identity headers (`x-user-id`, `authorization`) before forwarding a verified session identity downstream.
- c2a1169: Loosen internal `@solvapay/*` peerDependency ranges from `workspace:*` (exact) to `workspace:^` so a patch/minor bump of a peer no longer forces a major bump on its dependents. Affects `@solvapay/react` → `@solvapay/mcp-core`, `@solvapay/server` → `@solvapay/auth`, and `@solvapay/mcp` → `@solvapay/mcp-core`. This is a widening of the published peer range and is non-breaking for consumers.
- Updated dependencies [7a03c7f]
  - @solvapay/core@1.1.0

## 1.2.0

### Minor Changes

- 254498f: Expand `WebhookEventType` to the full live backend event catalog and derive the public union from the generated schema with a `WebhookPayloadObject` fallback for unlisted types.

## 1.1.1

### Patch Changes

- 26423fb: Await `trackUsage` on edge runtimes so paywall limits decrement correctly.

  Floating `trackUsage` promises were dropped when Cloudflare Workers returned
  the MCP response, so usage never reached the backend and free-quota gating
  never fired. All three paywall tracking paths now await tracking and swallow
  errors so tool calls stay reliable.

## 1.1.0

### Minor Changes

- f0ee414: Add first-class chatbot / streaming primitives across `@solvapay/server` and `@solvapay/react`.

  ### `@solvapay/server`
  - **New `solvaPay.payable({ productRef }).gate(req, opts)` primitive.** Decision-shaped paywall surface for streaming, SSE, and multi-step agent flows that don't fit the one-shot `.http()` / `.next()` / `.mcp()` adapter contract. Returns a discriminated union — `{ kind: 'paywall', response, content }` (pre-built 402) or `{ kind: 'allow', decision, customerRef, trackSuccess, trackFail }` with bound usage closures. `trackSuccess` / `trackFail` pre-fill `productRef`, `customerRef`, `requestId` and route through `ctx.waitUntil` when an `ExecutionContext`-shaped `ctx` is provided so Workers keep `trackUsage` alive past the response close. Multiple `trackSuccess` calls per allow decision are supported (per-step metering for AI SDK `onStepFinish`, LangChain `handleLLMEnd`, OpenAI `response.completed`).
  - **New `solvaPay.paywall.decide()` factory exposure.** The kernel `paywall.decide()` routine — already used internally by adapters — is now reachable on the public factory return so streaming handlers can consume the verdict directly without re-implementing limit checks + gate construction.
  - **New `buildPaywallGate(productRef, limits)` export.** Pure helper that converts a `LimitResponseWithPlan` (or any subset compatible with `apiClient.checkLimits`) into a `PaywallStructuredContent`. Extracted from `paywall.decide()`; both paths share the helper so wire shapes stay in lockstep. Exported from both `./` and `./edge` entrypoints.
  - **New types:** `PayableGateOptions`, `PayableGateResult`, `PayablePaywallResult`, `PayableAllowResult`.
  - The handler-shaped adapters (`.http`, `.next`, `.mcp`, `.function`) and `paywall.protect()` are unchanged.

  ### `@solvapay/react`
  - **`usePlans({ productRef })` `fetcher` is now optional.** When omitted, the hook reads `_config` via `SolvaPayContext` and routes through `defaultListPlans` — preferring `config.transport.listPlans` when available, falling back to `GET ${config.api.listPlans ?? '/api/list-plans'}`. Matches the existing fallback in `<PlanSelector>` / `<CheckoutLayout>` so consumers no longer need to hand-roll `useTransport()` + a fetcher just to call `usePlans`. Explicit `fetcher` overrides remain supported for advanced cases.
  - **New anonymous-auth helpers (`./adapters/auth`):**
    - `getOrCreateAnonymousCustomerRef(storageKey?)` — mints / persists an `anon_<uuid>` customer ref under `localStorage`. Falls back to the deterministic `'anon_ssr'` placeholder server-side.
    - `createAnonymousAuthAdapter(customerRef)` — returns an `AuthAdapter` whose `getToken()` and `getUserId()` both yield the supplied ref. Used to keep the SDK's auth-poll heuristic happy in apps without real authentication.
    - `resetAnonymousCustomerRef(storageKey?)` — clears the persisted ref plus the SDK's cached customer-ref entries so the next call mints a fresh identity.

  These are additive — no existing exports change. `chat-checkout-demo` is now built on `payable.gate()` + `<PaywallNotice>` and demonstrates the JWT real-auth migration in its README.

- b53abcb: Add `useLimits` — a backend-authoritative hook for rendering "X left" pills against any (product, meter) pair.

  The runtime portion of the backend's `LimitResponse` (the same data `paywall.decide()` consults internally on every gated request) is now exposed read-only so consumers can render an honest counter without reinventing the math client-side. Replaces two common patterns:
  - `floor(useBalance().credits / plan.creditsPerUnit)` for prepaid usage-based products.
  - `messageLimit - userMessageCount` local refs for free-tier products.

  Both collapse onto one source of truth.

  ### `@solvapay/react`

  ```tsx
  import { useLimits } from '@solvapay/react'

  const { remaining, withinLimits, refetch, adjustRemaining } = useLimits({
    productRef: 'prd_api',
    meterName: 'requests', // optional; defaults to 'requests'
  })
  ```

  The minimal projection (`remaining`, `withinLimits`, `meterName`, `activationRequired`) is intentional — `plans` / `balance` / `productDetails` are already surfaced by `usePlans` / `useBalance` / paywall structured content.

  `activationRequired: true` distinguishes "free tier waiting to be claimed" from "exhausted" — both look like `remaining: 0` on the wire, but only the latter should drive an "Upgrade" CTA. Pair with `useActivation` to flip the customer onto the free tier when the backend's default plan needs explicit activation:

  ```tsx
  const { activationRequired } = useLimits({ productRef })
  const { activate } = useActivation()
  const freePlan = plans.find(p => !p.requiresPayment && (p.freeUnits ?? 0) > 0)

  useEffect(() => {
    if (activationRequired === true && freePlan?.reference) {
      activate({ productRef, planRef: freePlan.reference })
    }
  }, [activationRequired, freePlan?.reference, productRef, activate])
  ```

  `adjustRemaining(delta)` mirrors `useBalance().adjustBalance` — applies an 8 s optimistic grace window then auto-refetches. Use after a successful gated action so the pill snaps before the trailing refetch lands. Module-level cache keyed by `customerRef:productRef:meterName` with a 10 s TTL that mirrors the backend paywall's `limitsCacheTTL`. When the transport doesn't implement `getLimits` (e.g. an MCP adapter without the route), the hook returns `null` for `remaining` / `withinLimits` with `loading: false` — graceful fallback matching `useUsage`'s behaviour when `getUsage` is absent.

  ### `@solvapay/server`

  New `checkLimitsCore(request, options)` route helper mirrors `listPlansCore` — reads `productRef` (required) and `meterName` (optional) from query string, authenticates via `getAuthenticatedUserCore`, returns the full `LimitResponseWithPlan`. Reachable from both `@solvapay/server` and `@solvapay/server/edge`.

  ### Transport layer

  `SolvaPayTransport` gains an optional `getLimits({ productRef, meterName? })` method (parallel to `getBalance` / `getUsage`). The default HTTP transport routes to `GET /api/limits` (configurable via `SolvaPayConfig.api.getLimits`).

  ### `useAutoActivateFreePlan`

  New hook that encapsulates the "silently activate the free plan when the backend reports `activationRequired: true`" pattern from the demo. Pairs `useLimits`, `usePlans`, and `useActivation` behind a one-shot guard keyed by `${customerRef}:${productRef}` so failed activations don't retry on every render. Returns `{ pending, activated, error }` — use `pending` as a skeleton gate so the UI doesn't flash "0 left" between the limits fetch and the post-activation refetch.

  ```tsx
  import { useAutoActivateFreePlan } from '@solvapay/react'

  const { pending: autoActivating } = useAutoActivateFreePlan({ productRef })

  <UsagePill loading={autoActivating || limitsLoading} remaining={limitRemaining} />
  ```

  When the product has no free plan to activate (e.g. a PAYG-only product whose default plan needs activation but is paid), `pending` stays `false` so the consumer commits to the backend's actual `remaining` instead of stalling on a skeleton.

  ### `usePlans` in-flight cache fix

  Reordered the cache check so the in-flight branch wins over the fresh-cache branch. Previously two sibling `usePlans` calls against the same `productRef` could race: the second caller hit the fresh-cache branch (the in-flight slot carries `plans: []` + a fresh timestamp) and locked itself into "loading=false, plans=[]" until the TTL expired. The in-flight branch now coalesces correctly, and the fresh-cache branch only matches when `plans.length > 0`. Behaviour is unchanged for single-mount use; concurrent callers no longer need a workaround.

  ### Non-breaking

  All additions are additive: `useBalance` / `useUsage` are unchanged, `getLimits` is optional on the transport interface so existing custom transports keep working without modification, and the `usePlans` cache reorder is a strict bugfix (no API change).

### Patch Changes

- b53abcb: Topup-only paywalls now emit `kind: 'activation_required'` (with the PAYG plans attached) instead of `kind: 'payment_required'`. Fixes the React SDK rendering "Upgrade to continue" / "Pick a plan below to keep chatting" on a surface that only shows an amount picker — the existing `<PaywallNotice.Heading>` / `<PaywallNotice.Message>` resolvers now pick the topup-flavored copy automatically ("Add credits to continue" / "You're out of credits. Add more below to keep going.").

  The swap is conservative — `buildPaywallGate` only re-discriminates when:
  1. `activationRequired` is not set (the customer already has an active plan), AND
  2. `classifyPaywallState` returns `topup_required` (active usage-based plan, out of credits), AND
  3. `limits.plans` contains at least one paid plan AND every paid plan is PAYG (`type: 'usage-based' | 'hybrid'`). Free plans are filtered out before the check, so a typical Free + PAYG product still counts as topup-only.

  When any of those conditions doesn't hold (no plans on the response, mixed PAYG + recurring product, etc.) the gate stays on `payment_required` so the heading / message stay accurate. The internal `paywall-state` classifier and the MCP narration text generated by `buildGateMessage` were already producing topup copy for this case via the `topup_required` state — only the structured `kind` discriminant on the wire changes.

  ### Backward compat

  HTTP / Next adapter consumers branching on `gate.kind === 'payment_required'` for the topup case will now see `gate.kind === 'activation_required'`. The shape is otherwise identical (with `plans`, `balance`, `productDetails` all populated when available). MCP `<McpCheckoutView>` / `PlanStep` `paywallKind` branching is unaffected because the MCP topup flow routes through `<McpTopupView>` (a separate view discriminator) rather than the upgrade plan-step UI.

  Consumers who relied on `kind === 'payment_required'` to mean "this customer is over their free quota and needs to choose a plan" should switch to checking `kind === 'payment_required'` OR (`kind === 'activation_required'` AND not every paid plan is PAYG) for the same intent.

## 1.0.12

### Patch Changes

- 8dd8638: Bump runtime `dotenv` dependency from `^17.4.1` to `^17.4.2` (patch). No behaviour change — picks up upstream bug fixes.

## 1.0.11

### Patch Changes

- Updated dependencies [40db2c4]
  - @solvapay/core@1.0.9

## 1.0.10

### Patch Changes

- 4b3de6a: Resync stable manifests so dependents pin to stable `@solvapay/core` and `@solvapay/auth` instead of the leftover `1.0.8-preview.10` references that the previous release accidentally baked into `@solvapay/server@1.0.9`, `@solvapay/next@1.0.8`, `@solvapay/mcp-core@0.2.1`, and `@solvapay/mcp@0.2.1`.

  The root cause was that `core`, `auth`, `solvapay` (CLI), and `react-supabase` had pre-release `1.0.8-preview.X` strings sitting in their `package.json` `version` fields on `main` (leftovers from the pre-changesets preview workflow that the migration commit never reset). Because no changeset had touched those four since the migration, changesets-action never bumped them, and `pnpm publish` substituted every `workspace:*` reference in the recently-released siblings with that literal preview string.

  This changeset:
  - Resets `core`, `auth`, `solvapay`, and `react-supabase` to the last actually-published stable (`1.0.7`) so the patch bumps below land on `1.0.8`.
  - Forces a patch bump on `server`, `next`, `mcp-core`, and `mcp` so they re-publish with their workspace dep references substituted from the now-stable `1.0.8` siblings.

  The publish workflow has also been hardened to reject any workspace package that carries a pre-release version identifier on `main` before invoking `changesets/action`, and `scripts/verify-npm-publishes.mjs` now checks each freshly-published manifest for `dependencies` / `peerDependencies` values that resolve to pre-release identifiers — both of which would have caught this regression.

- Updated dependencies [4b3de6a]
  - @solvapay/core@1.0.8
  - @solvapay/auth@1.0.8

## 1.0.9

### Patch Changes

- 0938625: `createRequestDeduplicator` now starts its background cleanup interval
  on first `deduplicate()` call instead of at construction time. Fixes a
  hard-boot failure on Cloudflare Workers (and any other runtime that
  forbids timers / async I/O in the global scope — see the Workers
  "Disallowed operation called within global scope" error) when the
  paywall's module-scope `sharedCustomerLookupDeduplicator` is
  instantiated during Worker module load.

  No observable behaviour change for existing Node / Deno / Supabase Edge
  consumers: the cleanup interval was always driven by cache turnover,
  and nothing is actually in the cache until the first `deduplicate()`
  call anyway.

From `1.0.8` onwards this changelog is generated by
[changesets](https://github.com/changesets/changesets) — entries
below are the hand-set rescue release that bypassed the Changesets
peer-dep cascade.

## 1.0.8

Two edge-entrypoint fixes, a gate-message narration refresh, and the
`@solvapay/fetch` → `@solvapay/server/fetch` consolidation. Hand-set
version (the Changesets peer-dep cascade would otherwise have forced
this to `1.1.0` because of the `text-only-paywall` minor; we're
keeping it on `1.0.x` because the public API surface is additive —
the new `./fetch` subpath and the restored edge re-exports are pure
additions, and the only semantic change is the gate `message` copy,
which is narration for LLMs, not a typed contract). See
`.changeset/hand-set-versions-consolidation.md` for the full
rationale.

### Fixed: edge entrypoint — restore missing paywall-state re-exports

`packages/server/src/edge.ts` now re-exports the pure paywall-state
engine (`buildGateMessage`, `buildNudgeMessage`, `classifyPaywallState`

- the `PaywallState` discriminant), the runtime type guard
  `isPaywallStructuredContent`, and the shared payment / MCP-bootstrap
  types (`PaymentMethodInfo`, `SdkMerchantResponse`, `SdkProductResponse`,
  `components`, `LimitResponseWithPlan`, `PaywallDecision`, etc.) that
  `@solvapay/mcp-core` already imports from its top-level
  `@solvapay/server` import.

Why: Deno (and every other `edge-light` / `worker` / `deno`
runtime) resolves `@solvapay/server` via the `deno` export condition
to `./dist/edge.js`. Before this fix the Node entrypoint
(`./dist/index.js`) carried the paywall-state helpers but the edge
entrypoint did not, so `@solvapay/mcp-core@0.2+` booted on Deno with
`SyntaxError: The requested module '@solvapay/server' does not
provide an export named 'buildNudgeMessage'` — the BOOT_ERROR the
Goldberg Supabase edge MCP deploy was hitting.

No semver-affecting surface change vs. the Node entrypoint — these
symbols were already stable on `./dist/index.js`.

### Added: edge-entrypoint regression smoke test

`packages/server/src/__tests__/edge-exports.test.ts` — a smoke test
that imports every symbol `@solvapay/mcp-core` / `@solvapay/mcp/fetch`
pull through their top-level `@solvapay/server` import and asserts
each one resolves on `./edge`. Complements the existing
`__tests__/edge-exports.unit.test.ts` (scoped to `*Core` route
helpers consumed by `@solvapay/fetch`).

Prevents a recurrence of the Goldberg boot crash where
`@solvapay/mcp-core@0.2` started importing `buildNudgeMessage` +
`isPaywallStructuredContent` from `@solvapay/server`; those lived
only in `src/index.ts`, so Deno's `deno` export condition resolved
to `dist/edge.js` and crashed at module-load time with `does not
provide an export named 'buildNudgeMessage'`.

### Changed: gate-message narration (SEP-1865 text-only paywall)

`classifyPaywallState` + a newly exported `buildGateMessage` produce
the narration that rides on `content[0].text` when a merchant
payable tool exhausts its paywall. The previous "Pick a plan below
to keep going" text is gone; the new narration names the recovery
intent tool (`upgrade` / `topup` / `activate_plan`) and inlines
`gate.checkoutUrl` for terminal-first hosts. Client code that
asserted substrings on `gate.message` needs to update.

The structured gate shape (`kind`, `checkoutUrl`, `plans`,
`balance`, `productDetails`) is unchanged — this is a narration
refresh, not a typed contract change. Released as patch despite the
copy shift because `gate.message` has always been documented as
narration, not a stable identifier.

### Added: `./fetch` subpath export (Web-standards Request → Response handlers)

Folds the standalone `@solvapay/fetch@1.0.0` package into
`@solvapay/server` as a new subpath export:

```diff
- import { checkPurchase } from '@solvapay/fetch'
+ import { checkPurchase } from '@solvapay/server/fetch'
```

Every export from the old package carries over unchanged:
`checkPurchase`, `trackUsage`, `createPaymentIntent`, `processPayment`,
`createTopupPaymentIntent`, `customerBalance`, `cancelRenewal`,
`reactivateRenewal`, `activatePlan`, `getPaymentMethod`, `listPlans`,
`syncCustomer`, `createCheckoutSession`, `createCustomerSession`,
`getMerchant`, `getProduct`, `solvapayWebhook`, `configureCors`. Same
signatures, same CORS-by-default behaviour, same `Deno.serve(handler)`
one-liner deploy pattern.

Why fold it in: the fetch handlers are ~290 LOC of thin
`Request → Response` wrappers around `*Core` helpers that already
live in `@solvapay/server`. Splitting them into their own package
was pulling its own peer-dep matrix + changeset file + install
instructions for zero runtime benefit — `@solvapay/fetch` had
`@solvapay/server` as a `dependencies:` anyway, so every install
already carried the server payload. Subpath export gives the same
ergonomics with one less install line.

Fixes a latent async-webhook bug while folding in:
`solvapayWebhook()` used to call `verifyWebhook({...})` WITHOUT
`await` and without explicitly importing from `'../edge'`. Deno
happened to resolve `@solvapay/server` to `./dist/edge.js` (async
Web Crypto variant), so the un-awaited Promise got coerced through
`options.onEvent(event)` as a Promise cast to `WebhookEvent` —
strict TypeScript handlers that destructured `event.type`
synchronously saw `undefined`. The new `./fetch` subpath imports
`verifyWebhook` from `'../edge'` explicitly and adds the missing
`await`, so the handler deterministically returns the parsed
`WebhookEvent` regardless of which export condition a consumer's
bundler picks.

Peer-dependencies: `@solvapay/auth` was already a peer of
`@solvapay/server` (required for the `*Core` route helpers'
authentication path), so fetch consumers don't need to install
anything new.

## Historical appendix — `@solvapay/fetch` (unpublished)

The standalone `@solvapay/fetch` package shipped `1.0.0` on
2026-04-25 as a rename of `@solvapay/supabase@1.0.1`. It had 0
external dependents and was inside the 72-hour unpublish window at
the time of consolidation. The `@solvapay/fetch` name is being
unpublished from npm alongside this `@solvapay/server@1.0.8`
release (see Step 8 of
[.cursor/plans/mcp_packages_consolidation_c16e83c1.plan.md](../../.cursor/plans/mcp_packages_consolidation_c16e83c1.plan.md)).
Consumers who installed the brief-lived `@solvapay/fetch@1.0.0`
upgrade by swapping the package name for the new subpath:

```diff
- "@solvapay/fetch": "^1.0.0"
+ "@solvapay/server": "^1.0.8"
```

```diff
- import { checkPurchase } from '@solvapay/fetch'
+ import { checkPurchase } from '@solvapay/server/fetch'
```

The source lineage `@solvapay/supabase` → `@solvapay/fetch` →
`@solvapay/server/fetch` is preserved in git history via `git mv`
on every file in the move.
