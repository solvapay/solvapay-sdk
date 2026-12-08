---
'create-solvapay': patch
---

Security: MCP tools generated from an OpenAPI spec now percent-encode path parameter values and refuse `.`, `..` and empty values, so a value can no longer reach a different endpoint on the upstream API. Tool input schemas also keep the spec's `pattern`, `minLength` and `maxLength` for string parameters. Rerun the generator for servers made with an earlier version to pick up the fix.
