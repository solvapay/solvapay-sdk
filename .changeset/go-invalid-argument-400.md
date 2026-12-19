---
'@solvapay/go': patch
---

The web routes now answer 400 instead of 500 when the SDK refuses a value the caller sent before calling the API, such as a payment-intent ID with a `..` piece, as the TypeScript SDK does. Errors with an upstream status keep that status.
