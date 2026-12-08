---
'create-solvapay': patch
---

Security: MCP tools generated from an OpenAPI spec now percent-encode path parameter values and refuse empty values and any value with a `.` or `..` piece, so a value can no longer reach a different endpoint on the upstream API, including upstreams that decode `%2F` before resolving the path. Tool input schemas also keep the spec's `pattern` (with Unicode semantics), `minLength` and `maxLength` (counted in characters) for string parameters. Rerun the generator for servers made with an earlier version to pick up the fix.
