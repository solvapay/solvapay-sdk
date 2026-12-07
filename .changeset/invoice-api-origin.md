---
'@solvapay/server': minor
'@solvapay/python': minor
'@solvapay/go': minor
---

An invoice's `origin` can be `api`: an invoice a merchant creates in its own app through the API, rather than one read from its books (`books`) or chosen at a SolvaPay checkout (`checkout`). Like a checkout invoice, it gets its id and number in the books later, through `markInvoiceIssued` (Python `mark_invoice_issued`). The generated types and models gain the value. Go: `api.UpsertInvoiceDtoOriginApi` and `api.SdkInvoiceResponseOriginApi`.
