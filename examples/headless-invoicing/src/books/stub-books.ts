/**
 * A stand-in for the merchant's accounting system. It numbers and issues
 * invoices, keeps the payments booked on them, and does bank matching: it
 * sees transfers arrive on the merchant's account and matches them to an
 * invoice by its payment reference.
 *
 * In a real integration this is the merchant's books, reached through their
 * API. Everything here is in memory.
 */

export type BooksInvoice = {
  /** The books' own id for the invoice: SolvaPay's `externalRef`. */
  id: string
  /** The number the books gave it: SolvaPay's `number`. */
  number: string
  solvapayRef: string
  customerName: string
  email: string
  currency: string
  total: number
  paymentReference: string
  lines: { description: string; quantity: number; unitPrice: number; vatRate: number }[]
  payments: BooksPayment[]
  cancelled: boolean
}

export type BooksPayment = {
  /** The books' id for the booked payment. */
  id: string
  amount: number
  paidAt: string
  how: 'bank_transfer' | 'bank_payment'
  /** Who saw the money first: the books' bank matching, or SolvaPay. */
  seenBy: 'bank_matching' | 'solvapay'
  /** The payment's id at whoever saw it, so it is booked once. */
  evidenceRef: string
}

export class StubBooks {
  private readonly invoices = new Map<string, BooksInvoice>()
  /**
   * Real books never reuse an invoice number or id, and SolvaPay refuses an
   * id that already belongs to another invoice. The stub keeps memory only,
   * so it starts numbering from the clock to stay unique across restarts.
   */
  private nextNumber = Number(String(Date.now()).slice(-8, -2))

  /** Creates the invoice in the books, which number it and send it to the customer. */
  createInvoice(
    input: Omit<BooksInvoice, 'id' | 'number' | 'payments' | 'cancelled'>,
  ): BooksInvoice {
    const existing = [...this.invoices.values()].find(i => i.solvapayRef === input.solvapayRef)
    if (existing) return existing // a webhook delivered twice books the invoice once
    const number = String(this.nextNumber++)
    const invoice: BooksInvoice = {
      ...input,
      id: `books_inv_${number}`,
      number,
      payments: [],
      cancelled: false,
    }
    this.invoices.set(invoice.id, invoice)
    return invoice
  }

  bySolvapayRef(ref: string): BooksInvoice | undefined {
    return [...this.invoices.values()].find(i => i.solvapayRef === ref)
  }

  /** Books a payment once per evidence id, whoever reports it. Returns the booked payment and whether it is new. */
  bookPayment(
    invoiceId: string,
    payment: Omit<BooksPayment, 'id'>,
  ): { payment: BooksPayment; isNew: boolean } {
    const invoice = this.invoices.get(invoiceId)
    if (!invoice) throw new Error(`No invoice ${invoiceId} in the books`)
    const already = invoice.payments.find(p => p.evidenceRef === payment.evidenceRef)
    if (already) return { payment: already, isNew: false }
    const booked = { ...payment, id: `books_pay_${invoice.number}_${invoice.payments.length + 1}` }
    invoice.payments.push(booked)
    return { payment: booked, isNew: true }
  }

  /**
   * Bank matching: a transfer arrived on the merchant's account quoting a
   * payment reference. The books book it on the matching invoice.
   */
  matchTransfer(paymentReference: string, amount: number, bankTransactionId: string) {
    const invoice = [...this.invoices.values()].find(i => i.paymentReference === paymentReference)
    if (!invoice) throw new Error(`No invoice in the books with reference ${paymentReference}`)
    const { payment, isNew } = this.bookPayment(invoice.id, {
      amount,
      paidAt: new Date().toISOString(),
      how: 'bank_transfer',
      seenBy: 'bank_matching',
      evidenceRef: bankTransactionId,
    })
    return { invoice, payment, isNew }
  }

  cancel(solvapayRef: string): void {
    const invoice = this.bySolvapayRef(solvapayRef)
    if (invoice) invoice.cancelled = true // a real system would issue a credit note
  }

  all(): BooksInvoice[] {
    return [...this.invoices.values()]
  }
}
