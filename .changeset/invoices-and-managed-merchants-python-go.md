---
'@solvapay/python': minor
'@solvapay/go': minor
---

The generated API clients gain the invoice and managed merchant operations and models (`create_invoice`, `list_invoices`, `get_invoice`, `record_invoice_payment`, `mark_invoice_issued`, `mark_invoice_viewed`, `cancel_invoice`, `create_managed_merchant`, `list_managed_merchants`, `get_managed_merchant`, `set_merchant_payee`), and the `invoice.*` webhook event types.

Python: a header parameter's argument drops its `X-SolvaPay-` prefix, so the merchant header is `merchant=`. An operation that answers both 200 and 201 with the same model, such as an upsert, now generates one method instead of failing the generator.

Go: a new `card` value elsewhere in the spec makes oapi-codegen prefix every `card` enum constant, so `api.Card` is now `api.GetPaymentMethodResponseCardKindCard`.
