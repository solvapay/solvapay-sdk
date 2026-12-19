# AGENTS.md — packages/

The TypeScript SDK, published to npm as `@solvapay/*`. It is the reference: other
languages copy its behaviour through `../conformance`.

## Releases

- **Every change to a published package ships a changeset** (`pnpm changeset`).
  Lead its body with what changed for integrators. Skip it only when the PR
  touches no published package.
- After you add or edit a changeset or an internal dependency range, run
  `pnpm changeset status --verbose`. It must end with "would release NO packages
  as a major", unless a package ships a breaking change backed by its own `major`
  changeset. A major you cannot trace to one is a peer-range cascade: find it, do
  not force versions.
- **An internal `peerDependencies` entry uses `workspace:^`, never `workspace:*`.**
  An exact pin turns any bump of the peer into a major for every dependent. Why,
  and the pre-1.0 caveat: `CONTRIBUTING.md`, "Internal peer dependencies". An
  explicit multi-major range (`^1.4.0 || ^2.0.0`) is right only when `git grep`
  proves the dependent does not use what broke; widening is a patch.
- Never hand-edit a `version` field. Changesets computes it.

## TypeScript

- No `any`, `as any` or suppression. Lint only warns; treat it as an error. Use
  `unknown` and narrow it.
- Named exports only, union types instead of `enum`, `@ts-expect-error` with a
  reason instead of `@ts-ignore`. The code has none of the alternatives; keep it so.

## MCP

Before you change `packages/mcp*`, `packages/react/src/mcp` or the MCP examples,
read `docs/contributing/mcp-apps-sdk-rules.md` (what the MCP surfaces may do) and
`docs/contributing/mcp-apps-host-contract.md` (what each host really does). Two
rules break things silently when missed:

- `@solvapay/mcp` is the only package that imports the official MCP SDK
  (`@modelcontextprotocol/core`, `/server`). Elsewhere, re-export types through
  `@solvapay/mcp-core`.
- In the widget, never render a bare `<a target="_blank">` or call
  `window.open()`: Claude's sandbox drops both without an error. Use
  `useExternalLinkClick()` or `useOpenExternal()`.

## Checks before you commit

`pnpm build`, `pnpm test` and `pnpm typecheck`. Add `pnpm validate:fetch-runtime`
when you touch `@solvapay/server/fetch` or `@solvapay/mcp/fetch`, and
`pnpm docs:validate-links` when you touch `docs/`.
