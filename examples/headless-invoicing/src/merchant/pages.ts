import type { BankPayment } from '../bank/stub-bank'
import { format, type MerchantApp } from './app'

type State = Awaited<ReturnType<MerchantApp['state']>>

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )

const STYLE = `
  :root { --ink:#1d2330; --muted:#667085; --line:#e4e7ec; --bg:#f7f8fa; --accent:#3557d4; }
  * { box-sizing:border-box } body { margin:0; font:14px/1.5 system-ui,-apple-system,sans-serif; color:var(--ink); background:var(--bg) }
  header { background:#fff; border-bottom:1px solid var(--line); padding:14px 28px; display:flex; justify-content:space-between; align-items:center }
  header b { font-size:16px } main { max-width:1180px; margin:0 auto; padding:24px 28px; display:grid; grid-template-columns:1.6fr 1fr; gap:20px }
  section { background:#fff; border:1px solid var(--line); border-radius:10px; padding:18px 20px }
  h2 { font-size:13px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); margin:0 0 12px }
  .tag { display:inline-block; font-size:11px; padding:1px 7px; border-radius:99px; background:#eef1f6; color:var(--muted); margin-left:6px; vertical-align:2px }
  .stub { background:#fff4e5; color:#9a5b00 } .proposed { background:#f0ebff; color:#5b3cc4 }
  table { width:100%; border-collapse:collapse } th,td { text-align:left; padding:8px 6px; border-bottom:1px solid var(--line); vertical-align:top } th { font-size:12px; color:var(--muted); font-weight:500 }
  .status { font-weight:600 } .open { color:#b54708 } .paid { color:#067647 } .cancelled { color:var(--muted) } .partially_paid { color:#175cd3 }
  button { font:inherit; border:1px solid var(--line); background:#fff; border-radius:6px; padding:4px 10px; cursor:pointer } button.primary { background:var(--accent); color:#fff; border-color:var(--accent); padding:7px 14px }
  form.inline { display:inline } .actions form { margin:0 4px 4px 0; display:inline-block }
  .big { font-size:28px; font-weight:700 } .muted { color:var(--muted) } select { font:inherit; padding:6px; border-radius:6px; border:1px solid var(--line) }
  ol.log { list-style:none; padding:0; margin:0; max-height:560px; overflow:auto; font-size:13px } ol.log li { padding:5px 0; border-bottom:1px dashed var(--line) }
  .who { display:inline-block; min-width:98px; font-weight:600 } .who-SolvaPay { color:var(--accent) } .who-Books { color:#9a5b00 } .who-Bank { color:#067647 }
  .full { grid-column:1 / -1 }
`

export function accountPage(state: State): string {
  const credits = state.balance?.credits ?? 0
  const invoices = state.invoices
    .map(({ order, invoice }) => {
      const actionable = invoice.status === 'open' || invoice.status === 'partially_paid'
      const booked = Boolean(invoice.number)
      return `<tr>
        <td><b>${esc(invoice.ref)}</b><div class="muted">${esc(order.id)} · OCR ${esc(invoice.reference.value)}</div></td>
        <td>${booked ? esc(invoice.number) : '<span class="muted">not yet</span>'}</td>
        <td>${format(invoice.amountDue)}<div class="muted">paid ${format(invoice.amountPaid)}</div></td>
        <td><span class="status ${esc(invoice.status)}">${esc(invoice.status.replace('_', ' '))}</span>
            <div class="muted">${invoice.payments.map(p => `${esc(p.method)} · ${esc(p.source)}`).join('<br>')}</div></td>
        <td class="actions">${
          actionable && booked
            ? `<form method="post" action="/invoices/${esc(invoice.ref)}/pay-by-bank"><button>Pay by bank</button></form>
               <form method="post" action="/invoices/${esc(invoice.ref)}/transfer"><button>Simulate transfer</button></form>
               <form method="post" action="/invoices/${esc(invoice.ref)}/cancel"><button>Cancel</button></form>`
            : order.creditsGiven
              ? `<span class="muted">${order.credits.toLocaleString('en')} credits given</span>`
              : ''
        }</td></tr>`
    })
    .join('')
  const books = state.books
    .map(
      b => `<tr><td><b>${esc(b.number)}</b><div class="muted">${esc(b.id)}</div></td><td>${format(b.total)}</td>
      <td>${b.cancelled ? 'credited' : b.payments.map(p => `${format(p.amount)} · ${p.seenBy === 'solvapay' ? 'reported by SolvaPay' : 'bank matching'}`).join('<br>') || '<span class="muted">unpaid</span>'}</td></tr>`,
    )
    .join('')
  const log = [...state.log]
    .reverse()
    .map(
      l =>
        `<li><span class="muted">${esc(l.at.slice(11, 19))}</span> <span class="who who-${esc(l.who)}">${esc(l.who)}</span> ${esc(l.text)}</li>`,
    )
    .join('')

  return `<!doctype html><html><head><meta charset="utf-8"><title>Example Analytics · Account</title><style>${STYLE}</style></head><body>
  <header><b>Example Analytics</b><span>Signed in as <b>${esc(state.customer.name)}</b> <span class="muted">${esc(state.customer.orgNumber)}</span></span></header>
  <main>
    <section><h2>Credits</h2><div class="big">${credits.toLocaleString('en')}</div><div class="muted">SolvaPay credit balance for ${esc(state.customer.customerRef)}</div></section>
    <section><h2>Buy credits</h2>
      <form method="post" action="/buy"><select name="kronor"><option>500</option><option selected>1000</option><option>2500</option></select> kr + VAT
      <button class="primary">Pay by invoice, 30 days</button></form>
      <p class="muted">Creates the invoice through SolvaPay's API. Credits are given when it is paid.</p>
      <form method="post" action="/reconcile"><button>Reconcile missed webhooks</button></form></section>
    <section class="full"><h2>Invoices <span class="tag">from SolvaPay</span></h2>
      <table><tr><th>Invoice</th><th>Number in the books</th><th>Amount</th><th>Status</th><th></th></tr>${invoices || '<tr><td colspan="5" class="muted">None yet</td></tr>'}</table>
      <p class="muted"><span class="tag proposed">proposed</span> Pay by bank goes through SolvaPay, which isn't built yet: the demo stands in for it. <span class="tag stub">stub</span> The bank and the books are stand-ins.</p></section>
    <section><h2>The books <span class="tag stub">stub</span></h2>
      <table><tr><th>Number</th><th>Total</th><th>Payments</th></tr>${books || '<tr><td colspan="3" class="muted">Empty</td></tr>'}</table></section>
    <section><h2>What happened</h2><ol class="log">${log}</ol></section>
  </main>
  <script>setInterval(() => { if (!document.querySelector('select:focus')) location.reload() }, 2500)</script>
  </body></html>`
}

export function bankPage(payment: BankPayment): string {
  const waiting = payment.status === 'awaiting_payer'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Stub Bank</title><style>${STYLE}
    body { display:grid; place-items:center; min-height:100vh } section { width:420px }</style></head><body>
  <section><h2>Stub Bank <span class="tag stub">stub</span></h2>
    <p>Approve a payment of</p><div class="big">${format(payment.amount)}</div>
    <p class="muted">To ${esc(payment.payeeAccount)}<br>Reference ${esc(payment.paymentReference)}<br>Payment ${esc(payment.id)}</p>
    ${
      waiting
        ? `<form method="post" class="inline"><input type="hidden" name="decision" value="approve"><button class="primary">Approve</button></form>
           <form method="post" class="inline"><input type="hidden" name="decision" value="reject"><button>Reject</button></form>`
        : `<p><b>${esc(payment.status)}</b></p><p><a href="${esc(payment.returnUrl)}">Back to Example Analytics</a></p>`
    }
  </section></body></html>`
}
