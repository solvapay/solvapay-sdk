---
'@solvapay/server': minor
---

The API client has `getPaymentIntent({ reference })`, for `GET /v1/sdk/payment-intents/{reference}`. It throws a `SolvaPayError` with status 404 when the intent is not found. Call it through `solvaPay.apiClient`.
