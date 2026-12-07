# AGENTS.md — openapi/

`sdk-v1.json` is copied from the platform; every language generates its client from it.

- Never edit `sdk-v1.json` or `sdk-v1.source` by hand: change the platform, then
  `pnpm spec:sync`. CI fails on drift.
- Regenerate each language's client in its own follow-up PR (`generate:types` in
  `packages/server`, `python/scripts/generate_client.py`, `go generate ./api`).
