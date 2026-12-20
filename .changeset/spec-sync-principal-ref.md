---
'@solvapay/server': patch
---

The generated API types follow the platform's spec: `CustomerResponse` carries an optional `principalRef`, and the customer lookup takes a `principalRef` query parameter. `getCustomer({ principalRef })` already sent it.
