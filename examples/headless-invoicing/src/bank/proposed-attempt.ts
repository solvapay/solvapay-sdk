/**
 * PROPOSED, NOT YET IN SOLVAPAY: paying an invoice by bank through SolvaPay.
 *
 * This module plays the part SolvaPay would play once it has an attempt route
 * on invoices. The merchant asks SolvaPay to start a bank payment for an
 * invoice, sends the payer to the returned URL, and waits for `invoice.paid`.
 * SolvaPay talks to the bank-payment provider, hears the outcome, and records
 * the payment on the invoice itself.
 *
 * Until that route exists, this stand-in records the payment through the
 * public API, so it shows on the invoice as `source: external`. When SolvaPay
 * does it, the same payment is `source: solvapay`. The merchant's side,
 * `startBankPayment` in, `invoice.paid` out, stays the same.
 *
 * Open: how SolvaPay confirms a bank payment settled. The provider never
 * holds the money, so "settled" here is the provider's word for it.
 */
import type { SolvaPayClient } from '@solvapay/server'
import type { StubBank } from './stub-bank'

export type BankAttempt = {
  id: string
  invoiceRef: string
  amount: number
  status: 'awaiting_payer' | 'succeeded' | 'failed' | 'cancelled'
  bankPaymentId: string
  redirectUrl: string
}

export class ProposedBankAttempts {
  private readonly attempts = new Map<string, BankAttempt>()

  constructor(
    private readonly solvapay: SolvaPayClient,
    private readonly bank: StubBank,
    private readonly log: (line: string) => void,
  ) {}

  /** Would be `solvapay.createInvoiceAttempt({ ref, method: 'bank_payment', returnUrl })`. */
  async startBankPayment(
    invoiceRef: string,
    returnUrl: string,
  ): Promise<{ attempt: BankAttempt; redirectUrl: string }> {
    // One live attempt per invoice: a second click sends the payer back to the
    // first, so they can't approve two payments for the same amount.
    const live = this.liveFor(invoiceRef)
    if (live) return { attempt: live, redirectUrl: live.redirectUrl }

    const invoice = await this.solvapay.getInvoice!({ ref: invoiceRef })
    if (invoice.status !== 'open' && invoice.status !== 'partially_paid') {
      throw new Error(`Invoice ${invoiceRef} is ${invoice.status}: nothing to pay`)
    }
    const payeeAccount = invoice.payee?.accounts?.[0]
    if (!payeeAccount) throw new Error(`Invoice ${invoiceRef} has no payee account to pay into`)

    const { payment, authorizeUrl } = this.bank.start(
      {
        amount: invoice.amountRemaining,
        currency: invoice.currency,
        payeeAccount: `${payeeAccount.scheme}:${payeeAccount.value}`,
        paymentReference: invoice.reference.value ?? invoice.ref,
        returnUrl,
      },
      async ({ payment: outcome, at }) => {
        const attempt = this.attempts.get(outcome.id)
        if (!attempt) return
        if (outcome.status !== 'settled') {
          attempt.status = 'failed'
          this.log(
            `SolvaPay (proposed): the bank payment for ${invoiceRef} was rejected; the invoice stays open`,
          )
          return
        }
        try {
          await this.solvapay.recordInvoicePayment!({
            ref: invoiceRef,
            amount: outcome.amount,
            method: 'bank_payment',
            paidAt: at,
            evidence: { ref: attempt.id, description: `Bank payment ${outcome.id}` },
          })
        } catch (error) {
          // The money has reached the merchant's account but isn't on the
          // invoice: someone must record it or refund it.
          attempt.status = 'failed'
          this.log(
            `SolvaPay (proposed): the bank payment ${attempt.id} settled but couldn't be recorded on ${invoiceRef} (${error instanceof Error ? error.message : error}); record or refund it by hand`,
          )
          return
        }
        attempt.status = 'succeeded'
        this.log(`SolvaPay (proposed): recorded the bank payment ${attempt.id} on ${invoiceRef}`)
      },
    )
    const attempt: BankAttempt = {
      id: `att_${payment.id.slice('bankpay_'.length)}`,
      invoiceRef,
      amount: payment.amount,
      status: 'awaiting_payer',
      bankPaymentId: payment.id,
      redirectUrl: authorizeUrl,
    }
    this.attempts.set(payment.id, attempt)
    this.log(`SolvaPay (proposed): started bank payment ${attempt.id} for ${invoiceRef}`)
    return { attempt, redirectUrl: authorizeUrl }
  }

  /** Withdraws the invoice's attempts the payer hasn't decided yet, when it's cancelled. */
  cancelFor(invoiceRef: string): number {
    let cancelled = 0
    for (const attempt of this.attempts.values()) {
      if (attempt.invoiceRef !== invoiceRef || attempt.status !== 'awaiting_payer') continue
      if (this.bank.cancel(attempt.bankPaymentId)) {
        attempt.status = 'cancelled'
        cancelled++
      }
    }
    return cancelled
  }

  private liveFor(invoiceRef: string): BankAttempt | undefined {
    return [...this.attempts.values()].find(
      a =>
        a.invoiceRef === invoiceRef &&
        a.status === 'awaiting_payer' &&
        this.bank.get(a.bankPaymentId)?.status === 'awaiting_payer',
    )
  }
}
