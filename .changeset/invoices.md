---
'@solvapay/server': minor
---

Invoices on the API client: create an invoice for one of your customers, send them its link, and follow it until it is paid.

- `createInvoice`, `listInvoices`, `getInvoice`, `markInvoiceIssued`, `markInvoiceViewed` and `cancelInvoice`. `origin: 'api'` is an invoice from your own app. SolvaPay sends the payer nothing: send them the invoice's `pageUrl`, a page where they can read and pay it.
- `recordInvoicePayment` and `reverseInvoicePayment` register payments made outside SolvaPay. Part payments and overpayments are worked out for you.
- `createInvoiceAttempt` and `getInvoiceAttempt` take a bank payment. Sandbox only for now: a live key is refused with a 409 `bank_payment_unavailable`.
- For reminders you send yourself: `listInvoices({ overdue: true })`, `createInvoiceReminder`, `markInvoiceReminderSent` and `releaseInvoiceReminder` keep a payer from being reminded twice or after paying. `pauseInvoiceChasing` and `resumeInvoiceChasing` put reminders on hold, for example during a dispute.
- Webhook types: every `invoice.*` event carries the invoice as `data.object` (`InvoiceWebhookObject`). `invoice.partially_paid`, `invoice.paid` and `invoice.overpaid` carry the payment as `data.payment` when one caused them, and `invoice.payment_reversed` always does.
- The types are exported from `@solvapay/server/edge` too, for Workers and other edge runtimes.
