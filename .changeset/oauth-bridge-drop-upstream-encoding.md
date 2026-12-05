---
'@solvapay/mcp': patch
---

Fix MCP client sign-in on Node servers that use `createOAuthFetchRouter`. The fetch OAuth bridge now drops `content-encoding`, `content-length`, `transfer-encoding` and `connection` from the upstream responses it passes on for `/oauth/register`, `/oauth/token` and `/oauth/revoke`. Node's `fetch` decodes SolvaPay's gzipped token response but kept `content-encoding: gzip`, so a Node adapter that copied every header sent plain JSON labelled as gzip, and clients such as OpenBot could not read the token.
