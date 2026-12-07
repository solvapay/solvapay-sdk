# AGENTS.md — go/

The Go SDK (`github.com/solvapay/solvapay-sdk/go`). It must pass the conformance cases in
`../conformance`.

- Never edit `../conformance` or `../openapi` from here. If a case looks wrong, raise it.
- Adopt new cases: make them pass (a mapping in `conformance/ops_<area>_test.go`), then
  `go run ./cmd/pin [--only <suite>]`. Cases newer than the pin are skipped.
- Generated, never by hand: `api/api.gen.go` (`go generate ./api`), `conformance.lock`,
  `mcp_widget.html` (`node scripts/sync_widget.mjs`; CI doesn't check this copy, so run it
  with `--check`).
- Errors are `*solvapay.Error` with the same `Code` and `Status` as the other SDKs. Branch on
  codes, never messages.
- Checks: `gofmt -l .` (empty), `go vet ./...`, `go test ./...`.
- Version: `go/package.json` is the source; bump it with a changeset naming `@solvapay/go`.
  Release tags (`go/vX.Y.Z`) are permanent: never move or delete one.
