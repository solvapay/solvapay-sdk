---
'@solvapay/go': minor
---

`Client.GetCustomerByPrincipalRef` finds a SolvaPay account's customer by its pairwise reference at your business (`ppl_…`, the principal an agent's token carries), as `getCustomer({ principalRef })` does in `@solvapay/server`. A missing customer is an `*Error` with `Status` 404.
