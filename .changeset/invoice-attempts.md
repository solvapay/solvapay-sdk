---
'@solvapay/server': minor
'@solvapay/python': minor
'@solvapay/go': minor
---

Bank payments on invoices (sandbox only for now). `createInvoiceAttempt({ ref, method: 'bank_payment', returnUrl })` starts a payment SolvaPay takes itself for what remains on an invoice: send the payer to the attempt's `redirectUrl`, SolvaPay's payment page for the invoice, which sends them on to their bank and back, then to `returnUrl`. `getInvoiceAttempt({ ref, attemptRef })` reads how it stands: `processing` once the bank accepted the payment (`acceptedAt`), `succeeded` when the money reached the payee (`settledAt`). Only then does SolvaPay record the payment on the invoice with `source: 'solvapay'` and send `invoice.paid` or `invoice.partially_paid`. Live answers 409 `bank_payment_unavailable`. New types `SdkInvoiceAttempt` and `CreateInvoiceAttemptRequest`. Python: `create_invoice_attempt` and `get_invoice_attempt` on the generated client. Go: `api.SdkInvoiceAttempt` and `api.CreateInvoiceAttemptDto`.
