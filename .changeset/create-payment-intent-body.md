---
'@solvapay/server': patch
---

`createPaymentIntent` now sends `purpose`, `amount`, `description`, `pricingTier` and `autoRecharge` when given. Its types accepted them, but the request dropped them, so a `usage_billing` intent with an amount was created as a product intent. The default idempotency key is named after the purpose when there is no plan.
