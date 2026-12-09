---
'create-solvapay': patch
---

Security: MCP tools generated from an OpenAPI spec now percent-encode path parameter values and refuse empty values and any value with a `.` or `..` piece, so a value can no longer reach a different endpoint on the upstream API. A piece is refused written plainly or as `%2e`, with tabs or newlines inside, or followed by `;`, `?` or `#`, which covers upstreams that decode the path once before resolving it. Tool input schemas also keep the spec's `minLength` and `maxLength` (counted in characters) for string parameters. Spec `pattern`s are not enforced, since a pattern can backtrack for seconds on one crafted value in JavaScript; the upstream still checks them. Rerun the generator for servers made with an earlier version to pick up the fix.
