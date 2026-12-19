---
'@solvapay/server': minor
---

`getCustomer({ principalRef })` finds a SolvaPay account's customer by its pairwise reference at your business (`ppl_…`, the `principal` an agent's token carries), and the result carries `principalRef`. A lookup by email that finds nobody now names the email in its error instead of `externalRef: undefined`.
