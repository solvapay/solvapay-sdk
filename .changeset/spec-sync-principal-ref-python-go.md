---
'@solvapay/python': minor
'@solvapay/go': minor
---

The generated API clients can find a customer by `principalRef`, a SolvaPay account's pairwise reference at your business (`ppl_…`, the `principal` an agent's token carries), and a customer carries `principalRef` when it is a SolvaPay account.

- Python: `get_customer_by_query(principal_ref=…)`, and `principal_ref` on `CustomerResponse`.
- Go: `PrincipalRef` on `CustomerSdkControllerGetCustomerByQueryParams` and on `CustomerResponse`.
