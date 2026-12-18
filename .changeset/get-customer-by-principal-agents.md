---
'@solvapay/agents': minor
---

`FakeSolvaPayApi` (`@solvapay/agents/testing`) finds an account's customer by `principalRef`, as SolvaPay does once the principal leaves `externalRef`. A lookup by `externalRef` no longer finds it, and `lookups` records the principals asked for. Tests that stub `getCustomer` and check `params.externalRef` need to check `params.principalRef`.
