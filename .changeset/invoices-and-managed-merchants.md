---
'@solvapay/server': minor
---

Invoices and managed merchants on the API client.

- `createInvoice`, `listInvoices`, `getInvoice`, `recordInvoicePayment`, `markInvoiceIssued`, `markInvoiceViewed` and `cancelInvoice` cover the `/v1/sdk/invoices` routes.
- `createManagedMerchant`, `listManagedMerchants`, `getManagedMerchant` and `setMerchantPayee` let a merchant create merchants for the businesses it serves and act for them with its own key. Pass `merchant: 'prov_…'` to any invoice method, or to `getMerchant`, to act for one; the client sends it as the `X-SolvaPay-Merchant` header.
- Webhook types: the `invoice.*` events carry the invoice as `data.object` (`InvoiceWebhookObject`) and, on `invoice.partially_paid` and `invoice.paid`, the payment as `data.payment`. An event delivered to a manager carries `merchant`, the merchant it happened to.
- The types are exported from `@solvapay/server/edge` too, for Workers and other edge runtimes.
