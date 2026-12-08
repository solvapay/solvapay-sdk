/**
 * The merchant's own app and its integration with SolvaPay. A signed-in
 * business customer buys credits and picks "pay by invoice". The merchant:
 *
 * 1. creates the invoice through SolvaPay's API (`origin: 'api'`);
 * 2. on `invoice.created`, creates it in its books and reports the number
 *    and id back (`markInvoiceIssued`), which sends `invoice.issued`;
 * 3. lets the customer pay by bank through SolvaPay (`createInvoiceAttempt`),
 *    and reads the attempt when they come back (`getInvoiceAttempt`);
 * 4. reports payments its books' bank matching sees (`recordInvoicePayment`),
 *    and books the payments SolvaPay saw;
 * 5. on `invoice.paid`, gives the customer the credits they bought.
 *
 * Every SolvaPay call here is a real call to the API. In sandbox the payer's
 * bank is SolvaPay's sandbox bank; the books are a stand-in (../books).
 */
import type { SolvaPayClient, WebhookEvent } from '@solvapay/server'
import type { StubBooks } from '../books/stub-books'

/** Platform credits per minor unit of currency. */
const CREDITS_PER_MINOR_UNIT = 100
const VAT_RATE = 25
const PAYMENT_TERMS_DAYS = 30

export type LogLine = {
  at: string
  who: 'Merchant app' | 'Books' | 'Bank' | 'SolvaPay'
  text: string
}

type Order = {
  id: string
  invoiceRef: string
  customerRef: string
  /** Credits bought, given when the invoice is paid. */
  credits: number
  creditsGiven: boolean
}

/** The signed-in customer. In a real app this comes from the merchant's own sign-in. */
export const DEMO_CUSTOMER = {
  name: 'Northwind Logistics AB',
  email: 'accounts-payable@northwind.example',
  orgNumber: '556677-8899',
  vatNumber: 'SE556677889901',
  country: 'SE',
}

/** The merchant's own account, where payers transfer money. SolvaPay never holds it. */
const MERCHANT_PAYEE = {
  name: 'Example Analytics AB',
  accounts: [{ scheme: 'se_bankgiro' as const, value: '5050-1055' }],
}

/** A Swedish OCR payment reference: the digits plus a Luhn check digit. */
export function ocrReference(digits: string): string {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 0) d *= 2
    sum += d > 9 ? d - 9 : d
  }
  return `${digits}${(10 - (sum % 10)) % 10}`
}

export class MerchantApp {
  readonly log: LogLine[] = []
  private readonly orders = new Map<string, Order>()
  /**
   * Order numbers are the idempotency key for creating the invoice, so they
   * must never repeat: a repeated key returns the invoice made the first time.
   * A real app takes them from its database; the demo keeps memory only, so
   * it starts from the clock.
   */
  private nextOrder = Number(String(Date.now()).slice(-9, -1))
  /** The bank payment last started on each invoice, to read when the payer comes back. */
  private readonly bankAttempts = new Map<string, string>()
  customerRef = ''

  constructor(
    private readonly solvapay: SolvaPayClient,
    readonly books: StubBooks,
  ) {}

  note(who: LogLine['who'], text: string): void {
    this.log.push({ at: new Date().toISOString(), who, text })
    console.log(`[${who}] ${text}`)
  }

  /** The signed-in customer as a SolvaPay customer, found by email or created. */
  async signIn(): Promise<void> {
    const found = await this.solvapay.getCustomer({ email: DEMO_CUSTOMER.email }).catch(() => null)
    this.customerRef =
      found?.customerRef ??
      (
        await this.solvapay.createCustomer!({
          email: DEMO_CUSTOMER.email,
          name: DEMO_CUSTOMER.name,
        })
      ).customerRef
    this.note(
      'Merchant app',
      `${DEMO_CUSTOMER.name} is signed in (SolvaPay customer ${this.customerRef})`,
    )
  }

  /** The customer buys credits for an amount before VAT, in whole kronor, and picks "pay by invoice". */
  async buyCreditsByInvoice(kronor: number): Promise<string> {
    const orderId = `order_${this.nextOrder++}`
    const net = Math.round(kronor * 100)
    const invoice = await this.solvapay.createInvoice!({
      // A retried request with the same key returns the same invoice, never a second one.
      idempotencyKey: orderId,
      origin: 'api',
      issueDate: new Date().toISOString().slice(0, 10),
      terms: PAYMENT_TERMS_DAYS,
      currency: 'SEK',
      amountDue: Math.round(net * (1 + VAT_RATE / 100)),
      lines: [
        {
          description: `Credits top-up, ${kronor} kr`,
          quantity: 1,
          unitPrice: net,
          vatRate: VAT_RATE,
        },
      ],
      reference: { scheme: 'se_ocr', value: ocrReference(orderId.replace(/\D/g, '')) },
      payer: {
        name: DEMO_CUSTOMER.name,
        email: DEMO_CUSTOMER.email,
        orgNumber: DEMO_CUSTOMER.orgNumber,
        vatNumber: DEMO_CUSTOMER.vatNumber,
        country: DEMO_CUSTOMER.country,
      },
      payee: MERCHANT_PAYEE,
    })
    // The invoice doesn't name the customer or what was bought, so the merchant keeps that itself.
    this.orders.set(invoice.ref, {
      id: orderId,
      invoiceRef: invoice.ref,
      customerRef: this.customerRef,
      credits: net * CREDITS_PER_MINOR_UNIT,
      creditsGiven: false,
    })
    this.note(
      'Merchant app',
      `Created invoice ${invoice.ref} for ${orderId} (${format(invoice.amountDue)} incl. VAT)`,
    )
    return invoice.ref
  }

  /** The handler for SolvaPay's webhooks, after the signature is checked. */
  async onWebhook(event: WebhookEvent): Promise<void> {
    if (!event.type.startsWith('invoice.')) return
    const invoice = (event.data as { object: Invoice }).object
    const payment = (event.data as { payment?: Payment }).payment
    this.note('SolvaPay', `Sent ${event.type} for ${invoice.ref}`)

    switch (event.type) {
      case 'invoice.created':
        if (invoice.origin === 'api' && !invoice.number) await this.bookInvoice(invoice)
        break
      case 'invoice.issued':
        this.note(
          'Books',
          `Sent invoice ${invoice.number} to ${invoice.payer.email}, due ${invoice.dueDate}`,
        )
        break
      case 'invoice.partially_paid':
      case 'invoice.paid':
        if (payment) this.bookPaymentSolvapaySaw(invoice, payment)
        if (event.type === 'invoice.paid') await this.giveCredits(invoice.ref)
        break
      case 'invoice.cancelled':
        this.books.cancel(invoice.ref)
        this.note('Books', `Credited invoice ${invoice.number ?? invoice.ref}`)
        break
    }
  }

  /** Creates the invoice in the books and reports the number and id back to SolvaPay. */
  private async bookInvoice(invoice: Invoice): Promise<void> {
    const booked = this.books.createInvoice({
      solvapayRef: invoice.ref,
      customerName: invoice.payer.name,
      email: invoice.payer.email ?? '',
      currency: invoice.currency,
      total: invoice.amountDue,
      paymentReference: invoice.reference.value ?? '',
      lines: (invoice.lines ?? []).map(l => ({ ...l, vatRate: l.vatRate ?? 0 })),
    })
    this.note('Books', `Created invoice ${booked.number} (${booked.id})`)
    await this.solvapay.markInvoiceIssued!({
      ref: invoice.ref,
      externalRef: booked.id,
      number: booked.number,
    })
    this.note('Merchant app', `Reported number ${booked.number} for ${invoice.ref}`)
  }

  /** Books a payment SolvaPay reports, unless the books already have it (the merchant reported it). */
  private bookPaymentSolvapaySaw(invoice: Invoice, payment: Payment): void {
    const booked = this.books.bySolvapayRef(invoice.ref)
    if (!booked) return
    const evidenceRef = payment.evidence?.ref ?? payment.ref
    const { isNew } = this.books.bookPayment(booked.id, {
      amount: payment.amount,
      paidAt: payment.paidAt,
      how: payment.method === 'bank_payment' ? 'bank_payment' : 'bank_transfer',
      seenBy: 'solvapay',
      evidenceRef,
    })
    if (isNew)
      this.note(
        'Books',
        `Booked ${format(payment.amount)} on invoice ${booked.number}, paid by bank through SolvaPay`,
      )
  }

  /** Gives the credits once, however often `invoice.paid` arrives. */
  private async giveCredits(invoiceRef: string): Promise<void> {
    const order = this.orders.get(invoiceRef)
    if (!order || order.creditsGiven) return
    await this.solvapay.assignCredits!({
      customerRef: order.customerRef,
      credits: order.credits,
      reason: `invoice_paid`,
      idempotencyKey: `credits-${invoiceRef}`,
    })
    order.creditsGiven = true
    this.note('Merchant app', `Gave ${order.credits.toLocaleString('en')} credits for ${order.id}`)
  }

  /**
   * The customer pays by bank through SolvaPay. Returns where to send them:
   * SolvaPay's payment page for the invoice, which sends them on to their bank
   * and back. Asking again while they haven't decided, or while the payment is
   * on its way, returns the same attempt, so a second click can't pay twice.
   */
  async payByBank(invoiceRef: string, returnUrl: string): Promise<string> {
    const attempt = await this.solvapay.createInvoiceAttempt!({
      ref: invoiceRef,
      method: 'bank_payment',
      returnUrl,
    })
    if (!attempt.redirectUrl) throw new Error(`Attempt ${attempt.ref} is ${attempt.status}`)
    this.bankAttempts.set(invoiceRef, attempt.ref)
    this.note(
      'Merchant app',
      `Started bank payment ${attempt.ref} for ${format(attempt.amount)} on ${invoiceRef}; sent the customer to SolvaPay's payment page`,
    )
    return attempt.redirectUrl
  }

  /**
   * The customer is back from their bank. The return itself proves nothing,
   * so the app reads the attempt. Credits still wait for `invoice.paid`.
   */
  async bankReturn(invoiceRef: string): Promise<InvoiceAttempt | null> {
    const attemptRef = this.bankAttempts.get(invoiceRef)
    if (!attemptRef) return null
    const attempt = await this.solvapay.getInvoiceAttempt!({ ref: invoiceRef, attemptRef })
    const outcome: Partial<Record<InvoiceAttempt['status'], string>> = {
      succeeded: `paid (payment ${attempt.paymentRef})`,
      processing: 'approved at their bank; the money is on its way',
      failed: `not paid (${attempt.failureCode}); the invoice stays open`,
      cancelled: `withdrawn (${attempt.failureCode}); nothing was paid`,
      expired: 'expired; nothing was paid',
      awaiting_payer: 'not decided yet',
      needs_review: 'paid, but SolvaPay could not put it on the invoice; it is being reviewed',
    }
    this.note(
      'Merchant app',
      `The customer is back from their bank: ${attempt.ref} is ${outcome[attempt.status] ?? attempt.status}`,
    )
    return attempt
  }

  /**
   * The other way to pay: a plain bank transfer quoting the OCR reference.
   * The books' bank matching sees it, and the merchant reports it to SolvaPay.
   */
  async simulateTransfer(invoiceRef: string, amount?: number): Promise<void> {
    const booked = this.books.bySolvapayRef(invoiceRef)
    if (!booked) throw new Error(`${invoiceRef} is not in the books yet`)
    const invoice = await this.solvapay.getInvoice!({ ref: invoiceRef })
    const paid = amount ?? invoice.amountRemaining
    const bankTransactionId = `banktx_${Date.now().toString(36)}`
    this.note('Bank', `A transfer of ${format(paid)} arrived quoting ${booked.paymentReference}`)
    const { payment, isNew } = this.books.matchTransfer(
      booked.paymentReference,
      paid,
      bankTransactionId,
    )
    if (!isNew) return
    this.note('Books', `Bank matching booked ${format(paid)} on invoice ${booked.number}`)
    await this.solvapay.recordInvoicePayment!({
      ref: invoiceRef,
      amount: payment.amount,
      method: 'bank_transfer',
      paidAt: payment.paidAt,
      evidence: { ref: payment.evidenceRef, description: `Matched by the books as ${payment.id}` },
    })
    this.note('Merchant app', `Reported the transfer on ${invoiceRef} to SolvaPay`)
  }

  async cancel(invoiceRef: string): Promise<void> {
    // SolvaPay refuses a bank payment the payer approves after this.
    await this.solvapay.cancelInvoice!({ ref: invoiceRef })
    this.note('Merchant app', `Cancelled ${invoiceRef}`)
  }

  /**
   * SolvaPay sends each webhook once, with no retry, and the app answers
   * before it handles one. So a webhook that was missed, or whose handling
   * failed, is made good here:
   *
   * - an open invoice with no number was never booked: book it;
   * - a paid invoice whose credits weren't given: give them. The credits'
   *   idempotency key is the invoice, so this never gives them twice.
   */
  async reconcile(): Promise<{ booked: number; credited: number }> {
    const unbooked = (await this.listAll('open')).filter(i => i.origin === 'api' && !i.number)
    for (const invoice of unbooked) await this.bookInvoice(invoice)
    const owed = (await this.listAll('paid')).filter(
      i => this.orders.get(i.ref)?.creditsGiven === false,
    )
    for (const invoice of owed) await this.giveCredits(invoice.ref)
    this.note(
      'Merchant app',
      `Reconciled: booked ${unbooked.length} open invoice(s) with no number, gave credits for ${owed.length} paid invoice(s)`,
    )
    return { booked: unbooked.length, credited: owed.length }
  }

  /** Every invoice with this status, page by page. */
  private async listAll(status: Invoice['status']): Promise<Invoice[]> {
    const all: Invoice[] = []
    for (let offset = 0; ; ) {
      const page = await this.solvapay.listInvoices!({ status, limit: 100, offset })
      all.push(...page.invoices)
      offset += page.invoices.length
      if (!page.invoices.length || offset >= page.total) return all
    }
  }

  /**
   * How the customer's bank payment on an unpaid invoice stands, so the page
   * can say it is on its way instead of offering to pay again.
   */
  private async bankPaymentOf(invoice: Invoice): Promise<InvoiceAttempt['status'] | undefined> {
    const attemptRef = this.bankAttempts.get(invoice.ref)
    if (!attemptRef || (invoice.status !== 'open' && invoice.status !== 'partially_paid')) {
      return undefined
    }
    const attempt = await this.solvapay.getInvoiceAttempt!({ ref: invoice.ref, attemptRef }).catch(
      () => null,
    )
    return attempt?.status
  }

  async state() {
    const invoices = await Promise.all(
      [...this.orders.values()].reverse().map(async o => {
        const invoice = await this.solvapay.getInvoice!({ ref: o.invoiceRef })
        return { order: o, invoice, bankPayment: await this.bankPaymentOf(invoice) }
      }),
    )
    const balance = this.customerRef
      ? await this.solvapay.getCustomerBalance!({ customerRef: this.customerRef }).catch(() => null)
      : null
    return {
      customer: { ...DEMO_CUSTOMER, customerRef: this.customerRef },
      balance,
      invoices,
      books: this.books.all(),
      log: this.log,
    }
  }
}

type Invoice = Awaited<ReturnType<NonNullable<SolvaPayClient['getInvoice']>>>
type Payment = Invoice['payments'][number]
type InvoiceAttempt = Awaited<ReturnType<NonNullable<SolvaPayClient['getInvoiceAttempt']>>>

export function format(minor: number): string {
  return `${(minor / 100).toLocaleString('sv-SE', { minimumFractionDigits: 2 })} kr`
}
