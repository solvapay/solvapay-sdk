@AGENTS.md

# Review instructions

The rules above are the repository's rules. Each folder's `AGENTS.md` adds its own.
This part only changes how a review weighs them.

## Important

- A change to an exported type, signature or behaviour of a published package
  without a changeset, or with a bump level that understates it.
- `workspace:*` in a `peerDependencies` entry.
- A hand edit to a generated file: `openapi/sdk-v1.json`, `conformance/cases.lock`,
  a language's `conformance.lock`, `go/api/api.gen.go`,
  `python/src/solvapay/_generated/`, or a widget copy (`go/mcp_widget.html`,
  `python/src/solvapay/mcp/mcp-app.html`).
- A conformance case changed to make a language other than TypeScript pass.
- A hand-written request, response or webhook payload type where the spec has the
  schema.
- An AI attribution trailer or footer in a commit or the PR body.

## Nit at most

Style that Prettier or ESLint owns.

## Skip

`openapi/sdk-v1.json`, `conformance/cases.lock`, generated clients, `pnpm-lock.yaml`
and `CHANGELOG.md` files: their content is generated. Read them only to catch a hand
edit.
