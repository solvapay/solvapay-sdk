/**
 * A stand-in for a bank-payment provider: the payer is sent to their bank,
 * approves a transfer to the payee's account, and the provider reports the
 * outcome server to server a moment later.
 *
 * Nothing here talks to a real bank. The authorize page is served by the
 * demo itself, and the report back is an in-process callback after a delay.
 */
import { randomBytes } from 'node:crypto'

export type BankPaymentStatus = 'awaiting_payer' | 'settled' | 'rejected' | 'cancelled'

export type BankPayment = {
  id: string
  amount: number
  currency: string
  /** The account the money goes to: the merchant's own. The provider never holds funds. */
  payeeAccount: string
  paymentReference: string
  status: BankPaymentStatus
  returnUrl: string
}

export type BankOutcome = { payment: BankPayment; at: string }

export class StubBank {
  private readonly payments = new Map<string, BankPayment>()
  private readonly listeners = new Map<string, (outcome: BankOutcome) => Promise<void>>()

  constructor(
    private readonly publicUrl: string,
    /** How long the provider takes to report the outcome. */
    private readonly reportDelayMs = 800,
  ) {}

  /** Starts a payment and returns where to send the payer. `onOutcome` is the provider's server-to-server report. */
  start(
    input: Omit<BankPayment, 'id' | 'status'>,
    onOutcome: (outcome: BankOutcome) => Promise<void>,
  ): { payment: BankPayment; authorizeUrl: string } {
    const payment: BankPayment = {
      ...input,
      id: `bankpay_${randomBytes(6).toString('hex')}`,
      status: 'awaiting_payer',
    }
    this.payments.set(payment.id, payment)
    this.listeners.set(payment.id, onOutcome)
    return { payment, authorizeUrl: `${this.publicUrl}/stub-bank/authorize/${payment.id}` }
  }

  /** Withdraws a payment the payer hasn't decided yet. Returns whether it was withdrawn. */
  cancel(id: string): boolean {
    const payment = this.payments.get(id)
    if (payment?.status !== 'awaiting_payer') return false
    payment.status = 'cancelled'
    return true
  }

  get(id: string): BankPayment | undefined {
    return this.payments.get(id)
  }

  /** The payer approves or rejects at their bank. The provider reports the outcome shortly after. */
  decide(id: string, approve: boolean): BankPayment {
    const payment = this.payments.get(id)
    if (!payment) throw new Error(`No bank payment ${id}`)
    if (payment.status !== 'awaiting_payer') return payment
    payment.status = approve ? 'settled' : 'rejected'
    const report = this.listeners.get(id)
    setTimeout(() => {
      report?.({ payment, at: new Date().toISOString() }).catch(error =>
        console.error(`Reporting ${id} failed:`, error instanceof Error ? error.message : error),
      )
    }, this.reportDelayMs)
    return payment
  }
}
