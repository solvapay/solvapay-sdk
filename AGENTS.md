# AGENTS.md — solvapay-sdk

Every SolvaPay SDK in one repo. TypeScript (`packages/`) is the reference: it owns the
contract (`openapi/`, `conformance/`) and every other language (`python/`, `go/`) must behave
the same. Each of those folders has its own AGENTS.md.

## Rules

- **One area per PR.** A PR that changes the contract (`openapi/`, `conformance/cases`,
  `cases.lock`, `case.schema.json`) and a language folder fails the "Contract boundary" check
  unless labelled `contract-change`.
- **Behaviour changes start in TypeScript:** change `packages/`, add or record a case, merge.
  Each language then adopts the case in its own PR and updates its pin; it can't publish
  until the pin matches `conformance/cases.lock`.
- **Payload types come from `openapi/sdk-v1.json`**, generated in every language. If a payload
  is missing, add its schema in the platform, then sync and regenerate. Webhook payload types
  (`packages/server/src/types/webhook.ts`) are hand-written until the spec covers webhooks.
- **Never hand-edit generated files:** the spec, `cases.lock`, a language's pin, generated
  clients, the widget copies.

## Checks

- TypeScript, from the root: `pnpm lint`, `pnpm typecheck`, `pnpm test`. After
  `pnpm spec:sync`, run `pnpm --filter @solvapay/server generate:types`; CI fails on drift.
- Python and Go: see their AGENTS.md.
- The `packages/server` integration tests need a running platform and are not in CI. Say in
  the PR whether you ran them.

## Branches, commits, pull requests

- Branch off `dev`, PRs into `dev`. Merging `dev` into `main` opens the release PR.
- A user-visible change to a published package needs a changeset (`pnpm changeset`).
- Conventional Commits. Link Linear with `Ref: DEV-NNN`, never `Closes`.
