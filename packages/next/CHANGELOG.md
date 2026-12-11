# @solvapay/next

## 1.4.5

### Patch Changes

- Updated dependencies [3d76436]
  - @solvapay/server@2.14.1

## 1.4.4

### Patch Changes

- Updated dependencies [ef1058b]
- Updated dependencies [2192cef]
- Updated dependencies [85e3c61]
- Updated dependencies [d361c25]
- Updated dependencies [cc8653a]
  - @solvapay/server@2.14.0

## 1.4.3

### Patch Changes

- Updated dependencies [00ba50d]
- Updated dependencies [28b14f5]
  - @solvapay/server@2.13.0

## 1.4.2

### Patch Changes

- Updated dependencies [b03ef76]
  - @solvapay/server@2.12.1

## 1.4.1

### Patch Changes

- Updated dependencies [57026b6]
- Updated dependencies [a2e2f9f]
- Updated dependencies [98a315b]
- Updated dependencies [0874abe]
- Updated dependencies [74dbdb7]
- Updated dependencies [f2b03e5]
- Updated dependencies [5960ef4]
- Updated dependencies [d4e90a8]
- Updated dependencies [80b8b65]
- Updated dependencies [5aa5637]
- Updated dependencies [261a5a7]
- Updated dependencies [267440c]
  - @solvapay/server@2.12.0
  - @solvapay/auth@1.3.0
  - @solvapay/core@1.9.0

## 1.4.0

### Minor Changes

- a90cfea: Node.js 22 or later is now required (`engines.node` is `>=22`). Node 18 and 20 are end-of-life and get no security fixes, including the 2026-10-21 Node.js security release. The SDK is now tested on Node 22, 24 and 26. On Node 22 the bundled npm 10 installs the MCP template, so the earlier advice to upgrade npm on Node 20 no longer applies.

### Patch Changes

- Updated dependencies [a90cfea]
  - @solvapay/auth@1.2.0
  - @solvapay/server@2.11.0

## 1.3.14

### Patch Changes

- Updated dependencies [b3edfd8]
  - @solvapay/core@1.8.0
  - @solvapay/server@2.10.1

## 1.3.13

### Patch Changes

- Updated dependencies [07ca69e]
  - @solvapay/server@2.10.0

## 1.3.12

### Patch Changes

- Updated dependencies [3f7c713]
- Updated dependencies [bd029af]
  - @solvapay/server@2.9.0

## 1.3.11

### Patch Changes

- Updated dependencies [af077fe]
  - @solvapay/server@2.8.0

## 1.3.10

### Patch Changes

- Updated dependencies [124d7e2]
  - @solvapay/server@2.7.0

## 1.3.9

### Patch Changes

- c67e78e: Stop asking an already-paying customer to switch plan on a credit shortfall, and stop minting hosted checkout sessions with a non-browsable MCP endpoint as `returnUrl`. Pass `returnUrl: null` to `createCheckoutSessionCore` to omit the field instead of falling back to the request origin.
- Updated dependencies [c67e78e]
- Updated dependencies [c67e78e]
  - @solvapay/server@2.6.0

## 1.3.8

### Patch Changes

- Updated dependencies [a67bb7c]
- Updated dependencies [d15f9ca]
- Updated dependencies [2e1b7f5]
  - @solvapay/server@2.5.0
  - @solvapay/core@1.7.1

## 1.3.7

### Patch Changes

- Updated dependencies [2205160]
  - @solvapay/server@2.4.1

## 1.3.6

### Patch Changes

- Updated dependencies [f994f1a]
- Updated dependencies [f994f1a]
- Updated dependencies [5d37370]
  - @solvapay/core@1.7.0
  - @solvapay/server@2.4.0

## 1.3.5

### Patch Changes

- Updated dependencies [a98faa9]
  - @solvapay/core@1.6.0
  - @solvapay/server@2.3.1

## 1.3.4

### Patch Changes

- Updated dependencies [68410b9]
- Updated dependencies [4af6384]
- Updated dependencies [e961226]
  - @solvapay/server@2.3.0

## 1.3.3

### Patch Changes

- Updated dependencies [a47adff]
  - @solvapay/core@1.5.0
  - @solvapay/server@2.2.1

## 1.3.2

### Patch Changes

- Updated dependencies [e936ac0]
- Updated dependencies [ec9c24c]
  - @solvapay/core@1.4.0
  - @solvapay/server@2.2.0

## 1.3.1

### Patch Changes

- Updated dependencies [800f081]
- Updated dependencies [800f081]
- Updated dependencies [848e235]
- Updated dependencies [800f081]
- Updated dependencies [f9543de]
- Updated dependencies [c6d3ddc]
- Updated dependencies [fd41b64]
- Updated dependencies [3a310eb]
- Updated dependencies [12f446b]
  - @solvapay/server@2.1.0
  - @solvapay/core@1.3.0

## 1.3.0

### Minor Changes

- ede9365: Add business purchase support for credit top-ups: shared BusinessDetails validation in core, TopupForm.BusinessDetails/Summary primitives, attachTopupBusinessDetails server SDK method, and checkout-demo example wiring.

### Patch Changes

- Updated dependencies [ede9365]
- Updated dependencies [dc46d8e]
- Updated dependencies [ee15454]
- Updated dependencies [6de3d97]
- Updated dependencies [985acd1]
  - @solvapay/core@1.2.0
  - @solvapay/server@2.0.0

## 1.2.2

### Patch Changes

- Updated dependencies [853e13f]
  - @solvapay/server@1.4.0

## 1.2.1

### Patch Changes

- 349777e: Auto-recharge can now be configured in the same top-up payment as the initial card charge, so integrators do not need a separate SetupIntent step before checkout.
  - **`@solvapay/react`**: `AutoRecharge` adds `deferCardSetup` and `onPendingConfig` to stage settings until payment; `useTopup`, `TopupForm`, and `createTopupPayment` accept optional `autoRecharge`; `balance.reconcileAfterUsageDebit()` starts post-debit polling without false bumps from optimistic debits alone.
  - **`@solvapay/server`**: `createTopupPaymentIntentCore` forwards optional `autoRecharge` to the SDK payment-intent API.
  - **`@solvapay/next`**: `createTopupPaymentIntent` route helper accepts the same `autoRecharge` body field.

- Updated dependencies [349777e]
- Updated dependencies [349777e]
  - @solvapay/server@1.3.0
  - @solvapay/core@1.1.1

## 1.2.0

### Minor Changes

- 2de7fd8: Add Auth0 identity adapters across `@solvapay/auth`, `@solvapay/react`, and `@solvapay/next` (`createAuth0AuthMiddleware`), plus a `next-auth0` scaffolder template. The Next.js middleware now strips client-supplied identity headers (`x-user-id`, `authorization`) before forwarding a verified session identity downstream.

### Patch Changes

- Updated dependencies [2de7fd8]
- Updated dependencies [c2a1169]
- Updated dependencies [7a03c7f]
  - @solvapay/auth@1.1.0
  - @solvapay/server@1.2.1
  - @solvapay/core@1.1.0

## 1.1.0

### Minor Changes

- 254498f: Export `processTopupPaymentIntent` from `@solvapay/next` so top-up payment intents can be processed through a dedicated server helper.

### Patch Changes

- Updated dependencies [254498f]
  - @solvapay/server@1.2.0

## 1.0.13

### Patch Changes

- Updated dependencies [26423fb]
  - @solvapay/server@1.1.1

## 1.0.12

### Patch Changes

- Updated dependencies [f0ee414]
- Updated dependencies [b53abcb]
- Updated dependencies [b53abcb]
  - @solvapay/server@1.1.0

## 1.0.11

### Patch Changes

- Updated dependencies [8dd8638]
  - @solvapay/server@1.0.12

## 1.0.10

### Patch Changes

- Updated dependencies [40db2c4]
  - @solvapay/core@1.0.9
  - @solvapay/server@1.0.11

## 1.0.9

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
  - @solvapay/server@1.0.10

## 1.0.8

### Patch Changes

- Updated dependencies [0938625]
  - @solvapay/server@1.0.9
