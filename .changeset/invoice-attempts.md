---
'@solvapay/server': minor
'@solvapay/python': minor
'@solvapay/go': minor
---

Bank payments on invoices (sandbox only for now). `createInvoiceAttempt({ ref, method: 'bank_payment', returnUrl })` starts a payment SolvaPay takes itself for what remains on an invoice: send the payer to the attempt's `redirectUrl`, and they come back to `returnUrl` once they have decided. `getInvoiceAttempt({ ref, attemptRef })` reads how it ended. When the money has moved SolvaPay records the payment on the invoice with `source: 'solvapay'` and sends `invoice.paid` or `invoice.partially_paid`. Live answers 409 `bank_payment_unavailable`. New types `SdkInvoiceAttempt` and `CreateInvoiceAttemptRequest`. Python: `create_invoice_attempt` and `get_invoice_attempt` on the generated client. Go: `api.SdkInvoiceAttempt` and `api.CreateInvoiceAttemptDto`.
