---
'@solvapay/python': minor
'@solvapay/go': minor
---

The generated API clients gain invoices: creating and listing them, registering and reversing payments, bank payments (sandbox only for now), and reserving, sending and pausing the reminders you send yourself. The `invoice.*` webhook event types are listed too.

Python: `create_invoice`, `list_invoices`, `get_invoice`, `mark_invoice_issued`, `mark_invoice_viewed`, `cancel_invoice`, `record_invoice_payment`, `reverse_invoice_payment`, `create_invoice_attempt`, `get_invoice_attempt`, `create_invoice_reminder`, `mark_invoice_reminder_sent`, `release_invoice_reminder`, `pause_invoice_chasing` and `resume_invoice_chasing`. An operation that answers both 200 and 201 with the same model, such as an upsert, now generates one method instead of failing the generator.

Go: the request and response models. A new `card` value elsewhere in the spec makes oapi-codegen prefix every `card` enum constant, so `api.Card` is now `api.GetPaymentMethodResponseCardKindCard`.
