# @solvapay/mcp changelog

## 0.5.3

### Patch Changes

- 2192cef: A paid call with no customer is now refused before SolvaPay is called. Before, the SDK sent `customerRef: "anonymous"` to the API, which has no such customer and answered 404 `Customer not found: anonymous`, so the call failed late with a 500 or an error result.
  - `decide()`, `payable.http`, `payable.next`, `payable.gate` and `payable.mcp` throw or answer 401 `identity_required` when the customer is empty or `"anonymous"`. Free allowances already did.
  - `payable.http` and `payable.next` now answer `identity_required` with 401, not 500. This also changes the status free allowances got.
  - `registerPayable` refuses a call with no signed-in customer the way `registerFree` does: `Unauthorized`, 401, `customer_ref missing from MCP auth context`.
  - The `get_user_info`, upgrade and manage-account virtual tools return `identity required` instead of calling the API for `"anonymous"`.

  A test or stub client that relied on calls with no customer reaching the handler now gets the 401.

## 0.5.2

### Patch Changes

- bb9b038: The protected-resource document is also served at its RFC 9728 path-suffixed URL, `/.well-known/oauth-protected-resource/mcp` (the well-known path with the MCP endpoint's path appended), by `createSolvaPayMcpFetch` and the Express `createMcpOAuthBridge`. Clients that start from the endpoint URL ask for it first and got a 404, then fell back to the root. There the resource is the endpoint URL (`https://host/mcp`), as RFC 9728 §3.3 requires; the root document still names the public base URL, and both name this server as the authorization server. A custom `mcpPath` moves the suffix with it.

## 0.5.1

### Patch Changes

- 3b7fecd: Merchant MCP servers built with `createSolvaPayMcpFetch` or `createMcpOAuthBridge` now verify every bearer token with SolvaPay (`/v1/customer/auth/userinfo`) before serving a request. The customer comes from SolvaPay's answer, never from the token's own payload, so a token SolvaPay doesn't recognise is refused with the 401 sign-in challenge. If SolvaPay can't be reached, the request gets a 503 instead of being served. Valid answers are cached for 60 seconds. `@solvapay/mcp-core` adds `createSolvaPayTokenVerifier` and `verifyAuthInfoFromBearer`. Upgrade is strongly recommended.

## 0.5.0

### Minor Changes

- a90cfea: Node.js 22 or later is now required (`engines.node` is `>=22`). Node 18 and 20 are end-of-life and get no security fixes, including the 2026-10-21 Node.js security release. The SDK is now tested on Node 22, 24 and 26. On Node 22 the bundled npm 10 installs the MCP template, so the earlier advice to upgrade npm on Node 20 no longer applies.

### Patch Changes

- a90cfea: The optional `@solvapay/mcp-core` peer range now also accepts `^0.5.0`.

## 0.4.5

### Patch Changes

- 760e8db: The UI resource now advertises `prefersBorder: true` on `resources/list` and `resources/read`. The host draws the widget frame.

## 0.4.4

### Patch Changes

- 87ddb16: Narrow the `@solvapay/server` peer to `^2.0.0`. The previous `^1.4.0 || ^2.0.0` branch matched nothing publishable — stable server 1.x stops at 1.3.0, and mcp-core imports `creditSignals` / `FreeLimit` that do not exist there.

## 0.4.3

### Patch Changes

- af077fe: Add `registerFree` for otherwise-free MCP tools with a per-customer cap declared in code. Tools that name the same `free-*` meter share one allowance; exhaustion emits the existing paywall gate (`paywallReason: 'limit_reached'`). Unidentified callers fail with `identity_required` instead of sharing an anonymous bucket. The scaffolder accepts a `free-capped` operation tier that emits `ctx.registerFree`.

## 0.4.2

### Patch Changes

- c67e78e: One ordered active-plan selector, invalidate the limits cache after `activate_plan`, stop double-emitting merchant JSON, and narrate every activate_plan status. Gate and account copy share one recovery vocabulary, print credit amounts next to money when the backend sends the peg, and point auto-recharge at the account portal.

## 0.4.1

### Patch Changes

- d15f9ca: Classify each SDK paywall denial honestly and name the recovery. Credit shortfalls report balance, cost and shortfall instead of "no active plan"; included-usage exhaustion reaches `limit_reached`; failed auto-upgrades keep `upgrade_required` with distinct copy. Gate messages append a named per-plan checkout ladder when the backend sends `plans[].checkoutUrl`.

  The `account` tool no longer crashes on a successful limits check (the backend never sends `plan`, and an unguarded `ref.length` threw). Tool errors now validate against the registered output schema so hosts report the real message instead of `-32602`. `attach_business_details` accepts every backend tax ID type. `already_purchased` completes activation. Top-up no longer invents a 100-credit peg when `creditsPerMinorUnit` is missing.

## 0.4.0

### Minor Changes

- 5d37370: Make MCP gate and intent-tool results usable on text-only hosts. Default `mode` is `auto`, the paywall gate names included usage and a pasteable https checkout URL, and narrators emit plan refs so recovery no longer depends on an iframe.

### Patch Changes

- 4771b85: Widen the `@solvapay/mcp-core` peer range to accept `^0.4.0`. Existing installs pinned to `^0.3.0` keep resolving to 0.3.x and are unaffected; moving to mcp-core 0.4.x is now an explicit opt-in that no longer forces a peer conflict.
- f994f1a: MCP core transport and narration for the account widget release.

  Account text-mode narration branches on the nine v3 states (A–F, H–J) and reads `usage.total` / `remaining` / `periodEnd`. Add UI-only `get_history` tool descriptor; auto-recharge view narration. Single-source intent-tool names from `MCP_TOOL_NAMES`; trim duplicated description prose.

  Stamp `_meta["openai/visibility"] = "private"` on UI-only transport tools so ChatGPT does not list them for the model. Make every tool result independently complete on `content[].text` (`dataInText` default on, embedded low-balance nudge, inline manage URL, named recovery calls). `registerPayable` accepts an opt-in `outputSchema`.

  Pass billing-country fields through MCP attach/confirm helpers.

## 0.3.0

### Minor Changes

- 12f446b: Migrate to the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server@2.0.0`, `@modelcontextprotocol/core@2.0.0`). The peer dependency swaps from `@modelcontextprotocol/sdk` to the split v2 packages, the `zod` peer is now `^4.2.0`, and `engines.node` is `>=20`.

  **`createSolvaPayMcpFetchHandler` changes shape.** `server: McpServer` is replaced by `factory: McpServerFactory`, so a fresh server is constructed per request via `createMcpHandler`. The `McpHandlerMode` / `mode` option (`sse-stateful`, `json-stateless`, …) is removed — use `responseMode: 'json' | 'sse' | 'auto'` to shape modern-era responses. 2025-era clients are still served through the SDK's default `legacy: 'stateless'` leg, so existing hosts keep working.

  **MCP Apps helpers now come from `@solvapay/mcp`.** `@modelcontextprotocol/ext-apps` has no v2 build, so its three server-side symbols (`registerAppTool`, `registerAppResource`, `RESOURCE_MIME_TYPE`) are vendored here and exported from this package alongside `RESOURCE_URI_META_KEY`; the ext-apps server peer is dropped. Replace `import { registerAppTool } from '@modelcontextprotocol/ext-apps/server'` with `import { registerAppTool } from '@solvapay/mcp'`. Client-side ext-apps usage inside iframe bundles is unaffected.

  All `registerTool` and intent-tool schemas are explicitly `z.object()`-wrapped for zod 4.2+ compatibility with the SDK's bundled converter.

  Fixes `registerPayable` handler-arg inference: `InferHandlerArgs` resolved a raw-shape `schema` to `Record<string, unknown>`, so handlers saw `unknown` args instead of the inferred type. Raw shapes and `z.object()` schemas both infer correctly again.

  The `@solvapay/mcp-core` peer is now the explicit range `^0.3.0` — the two packages ship in lockstep and this release requires the new `hideToolsByAudience` surface.

### Patch Changes

- 800f081: Fix the documented Express mounting pattern for `@solvapay/mcp/express`. Express calls middleware as `(req, res, next)`, so `toNodeHandler(handler)` mounted directly with `app.all('/mcp', ...)` receives `next` where it expects the pre-parsed body, then tries to re-read a stream that `express.json()` has already consumed — every authenticated `/mcp` call failed with `Parse error: Invalid JSON` right after OAuth succeeded. Pass `req.body` explicitly:

  ```ts
  const handleMcp = toNodeHandler(createMcpHandler(() => server))
  app.all('/mcp', (req, res) => {
    void handleMcp(req, res, req.body)
  })
  ```

- 3a310eb: Add tiered product config validation: sync `productRef` shape checks + one-line MCP config logging, enriched OAuth DCR failure diagnostics, opt-in `verifyProductConfiguration()` on `@solvapay/server`, and `solvapay doctor` for explicit network checks (secret key, product existence, readiness).

## 0.2.8

### Patch Changes

- e8490d8: Widen the `@solvapay/server` peer dependency range to `^1.4.0 || ^2.0.0`. Both packages consume only stable `@solvapay/server` exports (paywall helpers, nudge builders, the `SolvaPay` type) and are unaffected by the auto-recharge breaking change in `@solvapay/server@2.0.0`. Declaring the wider range keeps them installable against both `server@1.x` and `server@2.x`, so a `server` major no longer forces a false-major cascade onto `@solvapay/mcp` / `@solvapay/mcp-core` (and onward to `@solvapay/react` / `@solvapay/react-supabase`).

## 0.2.7

### Patch Changes

- 4892771: Stop upgrade/topup intent tools from inviting model retries in default `ui` mode by including assistant-audience plan narration alongside the UI placeholder, rewriting the placeholder to confirm the panel is shown, and marking checkout/topup as idempotent for dedupe-aware hosts. Replace `<McpApp>`'s timer-based `waitForInitialToolResult` mount race with an event-driven flow keyed on `classifyHostEntry`: intent entries consume the host's one-shot opening `toolresult` via the live handler (no duplicate intent-tool call), while `other` entries fetch bootstrap once.

  Add an idempotent `solvapay://bootstrap.json` MCP resource so widget remounts on hosts that scrub `structuredContent` (e.g. MCPJam) recover via `readServerResource` instead of replaying intent tools. Explicit refresh paths still use `fetchMcpBootstrap`.

- c2a1169: Loosen internal `@solvapay/*` peerDependency ranges from `workspace:*` (exact) to `workspace:^` so a patch/minor bump of a peer no longer forces a major bump on its dependents. Affects `@solvapay/react` → `@solvapay/mcp-core`, `@solvapay/server` → `@solvapay/auth`, and `@solvapay/mcp` → `@solvapay/mcp-core`. This is a widening of the published peer range and is non-breaking for consumers.
- 0eebbdb: Intent tools (`upgrade`, `topup`, `manage_account`) are now annotated `{ readOnlyHint: true, idempotentHint: true }` — they only open the UI or return a read-only bootstrap snapshot. UI-only transport tools dual-stamp `_meta.ui.visibility: ["app"]` and `_meta["openai/widgetAccessible"]: true` so the embedded iframe can invoke them on the ChatGPT Apps SDK runtime.
- 1ec6297: UI-only transport tools (`create_payment_intent`, etc.) now carry SEP-1865 `_meta.ui.visibility: ["app"]` so MCP Apps hosts hide them from the model while the embedded iframe can still invoke them. The proprietary `_meta.audience: "ui"` tag remains for server-side `hideToolsByAudience` on non-SEP-1865 hosts.

## 0.2.6

### Patch Changes

- Updated dependencies [254498f]
  - @solvapay/mcp-core@0.2.5

## 0.2.5

### Patch Changes

- 8dd8638: Bump the `@modelcontextprotocol/ext-apps` peer-dep range from `^1.5.0` to `^1.7.1`. Consumers pinned to the old range will now resolve to a compatible 1.7 build during install; the SDK's own behaviour is unchanged. Pair with `@solvapay/react@1.1.4` (or later) so the iframe-side `McpAppFull` interface accepts the tightened ext-apps event-listener generics.
  - @solvapay/mcp-core@0.2.4

## 0.2.4

### Patch Changes

- 36ac2ad: `hideToolsByAudience` on `createSolvaPayMcpServer` and `createSolvaPayMcpFetch` is now ChatGPT-aware. The audience filter still trims `tools/list` for text-only hosts (Claude Desktop, MCPJam, Cursor) so the LLM only sees the four intent tools — `upgrade`, `manage_account`, `activate_plan`, `topup` — alongside your own merchant-registered data tools, but it now **automatically returns the full eleven-tool catalog to ChatGPT**. Without this, ChatGPT's Custom Connector gateway re-validates iframe-initiated `tools/call` against the cached `tools/list` and rejects any hidden tool with `MCP error -32000: MCP Resource not found`, breaking the embedded SolvaPay iframe.

  The auto-detection runs against `request.headers['user-agent']` and the post-`initialize` `clientInfo.name`, both matched against `/openai-mcp/i`. Verified live against `openai-mcp/1.0.0 (ChatGPT)` on goldberg-demo (probe 2026-05-04). The pattern is liberal enough to survive a UA bump to `openai-mcp/2.x` without code changes.

  Pass the new object form to extend or override the bypass:

  ```ts
  hideToolsByAudience: {
    audiences: ['ui'],
    bypassWhen: ctx => /openai-mcp|future-iframe-host/i.test(
      ctx.extra?.requestInfo?.headers?.['user-agent'] ?? '',
    ),
  }
  ```

  Or pass `bypassWhen: () => false` to apply the filter unconditionally on a known text-only deployment.

  The array shorthand (`hideToolsByAudience: ['ui']`) keeps working — it's just shorthand for `{ audiences: ['ui'] }` and gets the default ChatGPT-aware bypass for free. No migration needed for existing integrators.

  New exports from `@solvapay/mcp-core`: `defaultIsChatGptRequest`, `ApplyHideToolsByAudienceContext`, `ApplyHideToolsByAudienceOptions`, `HideToolsByAudienceBypass`. New export from `@solvapay/mcp`: `HideToolsByAudienceConfig`.

  > **Note on semver level**: this change adds public API surface, which by strict semver would warrant a `minor` bump on these pre-1.0 packages. It's released as `patch` because a minor bump on a 0.x package puts the `workspace:*` reference held by dependents (`@solvapay/react`, `@solvapay/react-supabase`, etc.) "out of range" of `^0.2.x`, which the changesets cascade then promotes to a _major_ bump on every dependent — accidentally publishing `@solvapay/react@2.0.0` and similar majors despite no breaking changes. Once the SDK adopts a different inter-package versioning strategy (e.g. `linked` or `workspace:^`), the next `hideToolsByAudience`-style API addition can ship at the proper `minor` level.

- Updated dependencies [36ac2ad]
- Updated dependencies [9c66d68]
  - @solvapay/mcp-core@0.2.4

## 0.2.3

### Patch Changes

- @solvapay/mcp-core@0.2.3

## 0.2.2

### Patch Changes

- 4b3de6a: Resync stable manifests so dependents pin to stable `@solvapay/core` and `@solvapay/auth` instead of the leftover `1.0.8-preview.10` references that the previous release accidentally baked into `@solvapay/server@1.0.9`, `@solvapay/next@1.0.8`, `@solvapay/mcp-core@0.2.1`, and `@solvapay/mcp@0.2.1`.

  The root cause was that `core`, `auth`, `solvapay` (CLI), and `react-supabase` had pre-release `1.0.8-preview.X` strings sitting in their `package.json` `version` fields on `main` (leftovers from the pre-changesets preview workflow that the migration commit never reset). Because no changeset had touched those four since the migration, changesets-action never bumped them, and `pnpm publish` substituted every `workspace:*` reference in the recently-released siblings with that literal preview string.

  This changeset:
  - Resets `core`, `auth`, `solvapay`, and `react-supabase` to the last actually-published stable (`1.0.7`) so the patch bumps below land on `1.0.8`.
  - Forces a patch bump on `server`, `next`, `mcp-core`, and `mcp` so they re-publish with their workspace dep references substituted from the now-stable `1.0.8` siblings.

  The publish workflow has also been hardened to reject any workspace package that carries a pre-release version identifier on `main` before invoking `changesets/action`, and `scripts/verify-npm-publishes.mjs` now checks each freshly-published manifest for `dependencies` / `peerDependencies` values that resolve to pre-release identifiers — both of which would have caught this regression.

- Updated dependencies [4b3de6a]
  - @solvapay/mcp-core@0.2.2

## 0.2.1

### Patch Changes

- 7f33787: `createOAuthTokenHandler` + `createOAuthRevokeHandler` on both the
  fetch bridge (`@solvapay/mcp/fetch`) and the Express bridge
  (`@solvapay/mcp/express`) now only pass an upstream error body through
  unchanged when its `error` field is one of the nine RFC 6749 error
  codes accepted at the token endpoint (`invalid_request`,
  `invalid_client`, `invalid_grant`, `unauthorized_client`,
  `unsupported_grant_type`, `invalid_scope`, `server_error`,
  `temporarily_unavailable`, `access_denied`).

  Previously any upstream body with a string `error` field was treated
  as RFC-compliant and proxied verbatim. NestJS' default exception
  filter produces `{ error: "Unauthorized", message: "...", statusCode: 401 }`
  on 401 responses — the literal `"Unauthorized"` leaked through that
  gate, so strict MCP OAuth clients surfaced the token exchange as an
  opaque "auth failed" instead of the expected `invalid_client`.

  With this change, non-RFC bodies fall through to `deriveOAuthErrorCode`
  - `buildErrorDescription` which map the upstream status + message
    into a valid RFC 6749 code (e.g. `401 Unauthorized` →
    `{ error: 'invalid_client', error_description: 'Invalid or inactive client' }`).

  See Phase 2b of `.cursor/plans/preview_iteration_+_promote_roadmap_88a4eaa0.plan.md`
  for the original failure mode (SolvaPay API NestJS 401 surfacing as
  `Unauthorized` in the MCP Inspector smoke).

- Updated dependencies [7f33787]
  - @solvapay/mcp-core@0.2.1

From `0.1.1` onwards this changelog is generated by
[changesets](https://github.com/changesets/changesets) — entries below
the inaugural release are maintained by hand.

## 0.2.1

### Fixed: OAuth token-error normalizer no longer leaks non-RFC upstream labels (both bridges)

`createOAuthTokenHandler` / `createOAuthRevokeHandler` on **both**
adapter bridges (`@solvapay/mcp/fetch` and `@solvapay/mcp/express`)
previously treated any upstream body with a string `error` field as
RFC-compliant and proxied it verbatim. NestJS's default exception
filter ships `{ error: "Unauthorized", message, statusCode }` on 401
responses, so the literal `"Unauthorized"` leaked through unchanged
and strict MCP OAuth clients (MCPJam, MCP Inspector with validation)
surfaced the token exchange as an opaque "auth failed".

The pass-through gate on each bridge now checks membership in an RFC
6749 token error-code allow-list (`invalid_request`, `invalid_client`,
`invalid_grant`, `unauthorized_client`, `unsupported_grant_type`,
`invalid_scope`, `server_error`, `temporarily_unavailable`,
`access_denied`). Non-RFC bodies fall through to
`deriveOAuthErrorCode` + `buildErrorDescription`, which map the
upstream status + message into a valid RFC 6749 code:

- `401 Unauthorized` → `{ error: 'invalid_client', error_description: '...' }`
- `403 Forbidden` → `{ error: 'invalid_client', error_description: '...' }`
- `5xx` → `{ error: 'server_error', error_description: '...' }`

RFC-compliant upstream bodies (e.g. `{ error: 'invalid_grant', ... }`
from an expired authorization code) continue to pass through unchanged.

Surfaced during the Goldberg MCP Inspector smoke where the SolvaPay
API NestJS 401 on a bad `client_id` surfaced as a generic
`Unauthorized` to the MCP host instead of `invalid_client`.

## 0.2.0

Consolidation release: `@solvapay/mcp-fetch` and `@solvapay/mcp-express`
are folded into `@solvapay/mcp` as subpath exports, plus two behaviour
additions and the SEP-1865 text-only-paywall trim. Hand-set version
(bypasses the Changesets peer-dep cascade that would otherwise force
`mcp` to `1.0.0` when `@solvapay/server` bumps `1.0.7 → 1.0.8`). See
`.changeset/hand-set-versions-consolidation.md` for the full rationale.

### Changed (breaking): package consolidation — new subpath exports

The three adapter packages split in the 2026-04 reshuffle
(`@solvapay/mcp` + `@solvapay/mcp-fetch` + `@solvapay/mcp-express`)
are collapsed into a single `@solvapay/mcp` install with three
subpath exports:

| Before                  | After                       |
| ----------------------- | --------------------------- |
| `@solvapay/mcp`         | `@solvapay/mcp` (unchanged) |
| `@solvapay/mcp-express` | `@solvapay/mcp/express`     |
| `@solvapay/mcp-fetch`   | `@solvapay/mcp/fetch`       |

Migration — one-line import rewrites:

```diff
- import { createMcpOAuthBridge } from '@solvapay/mcp-express'
+ import { createMcpOAuthBridge } from '@solvapay/mcp/express'

- import {
-   createSolvaPayMcpFetch,
-   createSolvaPayMcpFetchHandler,
-   createOAuthFetchRouter,
- } from '@solvapay/mcp-fetch'
+ import {
+   createSolvaPayMcpFetch,
+   createSolvaPayMcpFetchHandler,
+   createOAuthFetchRouter,
+ } from '@solvapay/mcp/fetch'
```

Drop `@solvapay/mcp-fetch` / `@solvapay/mcp-express` from
`dependencies` / `devDependencies` — they're gone from npm. The two
source trees share one package now, so the long-standing
`registerPayableTool` duplication concern is resolved: the root entry
owns the canonical `AdditionalToolsContext`, and the `./fetch`
subpath re-exports the same type so merchants can portable a single
`additionalTools` callback between `createSolvaPayMcpServer` and
`createSolvaPayMcpFetch` without code changes.

Internals: the `McpServer` construction + descriptor-registration
loop was extracted into `internal/buildMcpServer.ts`. The root and
`./fetch` factories call the shared helper so both register the
same 11 tools in the same order off the same
`buildSolvaPayDescriptors` bundle — the previous sibling-copy diff
risk is gone.

### Added: `hideToolsByAudience` option

New `hideToolsByAudience?: string[]` option on
`CreateSolvaPayMcpServerOptions` +
`CreateSolvaPayMcpFetchOptions`. After registration, the factory
wraps the server's `tools/list` handler to drop any tool whose
`_meta.audience` matches one of the supplied values. Tools stay
`enabled: true` so `tools/call` still reaches their handlers — the
option only affects the `tools/list` response shape.

```ts
const server = createSolvaPayMcpServer({
  solvaPay,
  productRef: 'prd_video',
  resourceUri: 'ui://my-app/mcp-app.html',
  readHtml,
  publicBaseUrl,
  // Hide transport tools (create_payment_intent, process_payment,
  // create_checkout_session, cancel_renewal, reactivate_renewal,
  // create_customer_session, create_topup_payment_intent) from the
  // LLM's tool catalogue — the iframe can still invoke them for
  // server-side work.
  hideToolsByAudience: ['ui'],
})
```

Use `['ui']` when deploying to a text-host MCP client (Claude
Desktop, MCPJam, ChatGPT connectors) that won't embed the SolvaPay
iframe surface. The LLM then sees only the four intent tools
(`upgrade` / `manage_account` / `activate_plan` / `topup`) plus any
merchant-registered data tools. The shared implementation
(`applyHideToolsByAudience`) lives on `@solvapay/mcp-core@0.2.0`.

### Added (subpath `./fetch`): `createSolvaPayMcpFetch` unified factory

Top-level export that collapses the previous two-step dance (build
`McpServer` via `createSolvaPayMcpServer`, wrap in
`createSolvaPayMcpFetchHandler`) into a single call:

```ts
import { createSolvaPayMcpFetch } from '@solvapay/mcp/fetch'

Deno.serve(
  createSolvaPayMcpFetch({
    solvaPay,
    productRef,
    resourceUri: 'ui://my-app/mcp-app.html',
    readHtml: () => Deno.readTextFile('./mcp-app.html'),
    publicBaseUrl,
    apiBaseUrl,
    mode: 'json-stateless',
    hideToolsByAudience: ['ui'],
    additionalTools: ({ registerPayable }) => {
      // merchant tool registration here
    },
  }),
)
```

The factory accepts every option on `BuildSolvaPayDescriptorsOptions`
(descriptor construction) + every option on
`CreateSolvaPayMcpFetchHandlerOptions` (handler wiring) except
`server` — it builds the `McpServer` internally via the shared
descriptor loop.

### Added (subpath `./fetch`): stateless-fetch-safe transport modes

Two additive options on `CreateSolvaPayMcpFetchHandlerOptions`:

- `mode?: 'sse-stateful' | 'json-stateless' | 'sse-stateless'` —
  transport wiring preset. Defaults to `'sse-stateful'` (today's
  behaviour: SSE streaming + UUID `mcp-session-id` on `initialize`).
  `'json-stateless'` is what stateless fetch runtimes (Supabase
  Edge, Cloudflare Workers, Vercel Edge, Deno Deploy) want — it sets
  `{ sessionIdGenerator: undefined, enableJsonResponse: true }` on
  the underlying `WebStandardStreamableHTTPServerTransport` so the
  response wire shape is a single assembled JSON body (not an SSE
  stream that can be cut off by the per-request `transport.close()`
  in the handler's finally block).
- `buildTransport?: () => WebStandardStreamableHTTPServerTransport`
  — escape hatch for callers with bespoke transport configuration.
  When provided, `mode` / `sessionIdGenerator` are ignored; the
  handler still manages `server.connect(transport)` +
  `transport.close()` per request.

Under the hood, every mode now runs `transport.close()` in a
`finally` block so the server's `_transport` slot is released for
the next request, and concurrent requests serialise through a
shared connect-close mutex so two overlapping calls never
double-connect the same `McpServer` (previously surfaced as
`"Already connected to a transport"` on the second request).

### Removed (breaking): `resourceUri` on `registerPayableTool`

Per the SEP-1865 text-only-paywall rationale, `registerPayableTool`
no longer accepts or honours the `resourceUri` option. Merchant
payable tools use text-only paywall / nudge responses; the widget
iframe only opens when the user deliberately invokes one of the
three intent tools. One-line fix for direct callers: delete the
`resourceUri` argument. The convenience `registerPayable({...})`
binding inside `createSolvaPayMcpServer({ additionalTools })` /
`createSolvaPayMcpFetch({ additionalTools })` already strips it
transparently.

## 0.1.0

Inaugural release. The official `@modelcontextprotocol/sdk` +
`@modelcontextprotocol/ext-apps` adapter for the SolvaPay MCP toolbox:

- `createSolvaPayMcpServer(options)` — the happy-path one-liner that
  registers every paywalled SolvaPay tool (transport tools + `open_*`
  bootstrap tools + the inline MCP App UI resource) on an `McpServer`
  instance.
- `registerPayableTool(server, descriptor, handler, extras?)` — the
  escape hatch for integrators who want to merge SolvaPay-paywalled
  tools into an existing MCP server without surrendering server
  ownership.
- `readBundledMcpAppHtml()` / `bundledMcpAppHtml` — ship the inline
  React iframe payload without importing from a subpath.

Only package in the reshuffle that peer-depends on
`@modelcontextprotocol/sdk ^1.29` and `@modelcontextprotocol/ext-apps
^1.5`. Depends on `@solvapay/mcp-core` for framework-neutral
descriptors.

### Rename history

`@solvapay/mcp` is the rename of the old `@solvapay/mcp-sdk` package.
The old `@solvapay/mcp-sdk` name was never published to npm — this is
a clean first publish, no migration shim. Existing integrators should
switch their imports:

```diff
- import { createSolvaPayMcpServer, registerPayableTool } from '@solvapay/mcp-sdk'
+ import { createSolvaPayMcpServer, registerPayableTool } from '@solvapay/mcp'
```

The package name swap gives the default "I want the SolvaPay MCP
server" import the obvious name (`@solvapay/mcp`); the
framework-neutral contracts moved to `@solvapay/mcp-core`; the Node
OAuth bridge that used to live on `@solvapay/mcp` moved to
`@solvapay/mcp-express`.
