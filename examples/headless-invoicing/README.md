# Headless invoicing

A merchant offers "pay by invoice" in its own web app, with no SolvaPay
checkout. A signed-in business customer buys credits and picks invoice. The
merchant creates the invoice through SolvaPay's API, books it in its own
accounting system, and gives the credits when the invoice is paid.

Every SolvaPay call is real. One part is a stand-in: **the books**
(`src/books/stub-books.ts`), the merchant's accounting system. It numbers and
sends the invoice and does bank matching.

Paying by bank goes through SolvaPay. In sandbox the payer's bank is
SolvaPay's **sandbox bank**: a page where the payer picks a made-up bank and
approves or rejects. No real money moves. Live has no bank-payment provider
yet and answers 409 `bank_payment_unavailable`.

> Needs a platform with invoices, the `api` origin and invoice attempts. The
> invoice methods of `@solvapay/server` are in preview.

## The flow

1. The customer picks **Pay by invoice**. The app calls `createInvoice` with
   `origin: 'api'`, an OCR payment reference and the merchant's bankgiro as
   payee. The order number is the idempotency key.
2. SolvaPay sends `invoice.created`. The app creates the invoice in the books
   and reports the books' id and number with `markInvoiceIssued`. SolvaPay
   sends `invoice.issued`, and the books send the invoice to the customer.
3. The customer pays, in one of two ways:
   - **Pay by bank:** the app calls `createInvoiceAttempt` and sends the
     payer to its `redirectUrl`. They approve at their bank (the sandbox bank)
     and come back to the app, which reads the attempt with
     `getInvoiceAttempt`. SolvaPay records the payment itself
     (`source: 'solvapay'`, the attempt as evidence) and sends `invoice.paid`
     with it. The app books it.
   - **Bank transfer:** the payer transfers the money quoting the OCR
     reference. The books' bank matching books it, and the app reports it with
     `recordInvoicePayment`, using the bank transaction as evidence.
4. On `invoice.paid`, the app gives the credits with `assignCredits`, keyed by
   the invoice so it happens once.

The invoice doesn't name the customer or what was bought, so the app keeps
that itself, keyed by the invoice's `ref`.

## Things the demo shows on purpose

- **Payments are booked once.** Every payment carries evidence (the bank
  transaction or the attempt). The books skip evidence they already hold.
  SolvaPay records a repeated report once, and refuses the same evidence with
  another amount (`invoice_payment_evidence_reused`).
- **Webhooks arrive once.** SolvaPay doesn't retry a delivery. **Reconcile
  missed webhooks** books any open invoice that has no number yet, and gives
  the credits for any paid invoice that didn't get them.
- **One bank payment at a time.** A second **Pay by bank** on the same
  invoice returns the attempt still waiting for the payer. After the invoice
  is cancelled, the bank refuses to pay it (`invoice_not_payable`).
- **The return proves nothing.** The app reads the attempt when the payer
  comes back, and gives credits only on `invoice.paid`.
- **Keys and ids never repeat.** A repeated idempotency key returns the first
  invoice, and SolvaPay refuses a books id that already belongs to another
  invoice (`invoice_external_ref_taken`).

## Run it

Against a local platform stack (`http://localhost:3010`), with a sandbox
secret key:

```bash
pnpm install
pnpm --filter @solvapay/server... build
cd examples/headless-invoicing
export SOLVAPAY_SECRET_KEY=sk_sandbox_...
pnpm register-webhook   # registers http://localhost:3092/webhooks/solvapay and keeps its secret in .data/
pnpm dev                # http://localhost:3092
```

Then, with the app running, check every path:

```bash
pnpm e2e
```

`pnpm e2e` pays one invoice by bank, pays one with two transfers (with a
repeated and a conflicting report), and rejects then cancels a third. It
makes the payer's choices on the sandbox bank through the API its page uses,
and checks SolvaPay, the books and the credit balance after each step.

The other settings are in [`.env.example`](./.env.example).
