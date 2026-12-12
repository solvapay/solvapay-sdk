---
'@solvapay/server': patch
---

The web route helpers now answer 400 instead of 500 when the SDK refuses a value the caller sent before calling the API, such as a payment-intent ID with a `..` piece. The response body is unchanged, and errors with an upstream status keep that status.
