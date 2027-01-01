/* One customer's statement: every job they agreed to, what it cost, what they
   have paid and what is left. For the builder or landlord with four fences, who
   asks for one sheet and not four invoices.

   Each job is billed by the invoice's own rule (invoiceFigures), so the two
   papers cannot disagree. A job that has no bill is never left off without a
   word: the page tells the office which, and why.

   Pure: the page hands over the jobs and its own money answers. */

import { invoiceFigures, invoiceNo, paperHead, paperPage } from './job-paper.mjs';

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * @param jobs     the customer's jobs (customer-page.mjs, `sure`)
 * @param payments the ledger's rows: {job_sync_id, amount, received_at}
 * @param ask      { total(job), kept(job), paid(job) }: the page's own rules
 * @returns { jobs: [{j, total, paid, balance}], billed, paid, due, back,
 *   payments: the rows behind `paid`, oldest first, or null when they do not
 *   add up to it, leftOut: [{j, why}], markedPaid: [job], disputed: [job] }
 *
 * `due` and `back` are kept apart: too much paid on one fence does not by
 * itself settle another.
 */
export function statementOf(jobs, payments, ask) {
  const rows = [], leftOut = [];
  (jobs || []).forEach((j) => {
    const paid = cents(ask.paid(j));
    // Turned down after a yes: the yes is still on the job, and nothing asks
    // for its money (customerMoney, and quote-view's declinedAfterYes).
    const f = j.status === 'DECLINED' && !j.cancelled_at ? { ok: false, why: 'notAgreed' }
      : invoiceFigures({ job: j, total: ask.total(j), kept: ask.kept(j), paid });
    if (f.ok) {
      // Cancelled, nothing kept, nothing paid: there is nothing to say about it.
      if (f.total > 0.005 || f.paid > 0.005) rows.push({ j, total: f.total, paid: f.paid, balance: f.balance });
    } else if (f.why !== 'notAgreed' || paid > 0.005) leftOut.push({ j, why: f.why });
  });
  const when = (j) => String(j.signed_at || j.quote_approved_at || j.created_at || '');
  rows.sort((a, b) => when(a.j).localeCompare(when(b.j)) || (a.j.id - b.j.id));
  const sum = (f) => cents(rows.reduce((s, r) => s + f(r), 0));
  const paid = sum((r) => r.paid);
  const mine = new Map(rows.map((r) => [r.j.sync_id, r.j]));
  const got = (payments || []).filter((p) => mine.has(p.job_sync_id) && Math.abs(Number(p.amount) || 0) > 0.005)
    .map((p) => ({ j: mine.get(p.job_sync_id), on: p.received_at, amount: cents(p.amount) }))
    .sort((a, b) => String(a.on || '').localeCompare(String(b.on || '')));
  return {
    jobs: rows, leftOut, paid, billed: sum((r) => r.total),
    due: sum((r) => Math.max(0, r.balance)), back: sum((r) => Math.max(0, -r.balance)),
    // A list that disagrees with the sum beside it is one she is right to question.
    payments: Math.abs(cents(got.reduce((s, p) => s + p.amount, 0)) - paid) < 0.01 ? got : null,
    // Ticked "Paid in full" by hand with payments missing: this would ask for
    // money the office believes it has.
    markedPaid: rows.filter((r) => r.balance > 0.005 && r.j.payment_status === 'PAID_IN_FULL').map((r) => r.j),
    // Reads as paid, and the bank may have taken it back.
    disputed: rows.filter((r) => r.j.dispute_opened_at && !r.j.dispute_closed_at).map((r) => r.j),
  };
}

/**
 * m: {lang, company, printedOn, customer: {name, phone, email}, st: statementOf(...)}
 * fx: {t, esc, money, day}
 */
export function customerStatementHtml(m, fx) {
  const { esc, t, money, day } = fx;
  const { st } = m, cu = m.customer || {};
  const place = (j) => j.address || j.customer_name || t('jobUntitled');
  const num = (n) => `<td class="num">${esc(money(n))}</td>`;
  const last = (label, n) => `<tr class="due"><td colspan="3">${esc(label)}</td>${num(n)}</tr>`;
  const body = `${paperHead({ ...m, ref: '' }, fx, t('stTitle'))}
<div class="grid"><div><span class="label">${esc(t('paperBillTo'))}</span>${[cu.name, cu.phone, cu.email].filter(Boolean).map(esc).join('<br>')}</div></div>
<h2>${esc(t('matColJobs'))}</h2>
<table><thead><tr><th>${esc(t('paperJobAt'))}</th><th class="num">${esc(t('stColBilled'))}</th><th class="num">${esc(t('paperPaid'))}</th><th class="num">${esc(t('stColLeft'))}</th></tr></thead><tbody>${
  st.jobs.map((r) => `<tr><td>${esc(place(r.j))}<br><span class="muted">${esc(t('paperNo', invoiceNo(r.j.id)))}${
    r.j.cancelled_at ? ` · ${esc(t('paperRowKept'))}` : ''}</span></td>${num(r.total)}${num(r.paid)}${num(r.balance)}</tr>`).join('')}
<tr class="total"><td>${esc(t('paperTotal'))}</td>${num(st.billed)}${num(st.paid)}<td></td></tr>
${last(t('paperBalanceDue'), st.due)}${st.back > 0.005 ? last(t('paperOwedBack'), st.back) : ''}</tbody></table>
${st.payments && st.payments.length ? `<h2>${esc(t('custSecPayments'))}</h2>
<table><tbody>${st.payments.map((p) => `<tr><td>${esc(p.on ? day(p.on) : '')}</td><td>${esc(place(p.j))}${
    p.amount < 0 ? ` · ${esc(t('stRefund'))}` : ''}</td>${num(p.amount)}</tr>`).join('')}</tbody></table>` : ''}
${st.due > 0.005 && m.company && m.company.name ? `<p class="note">${esc(t('stPayNote', m.company.name.replace(/\.$/, '')))}</p>` : ''}
<footer>${esc(t('paperThanks'))}</footer>`;
  return paperPage(m.lang, esc(`${t('stTitle')}${cu.name ? ' - ' + cu.name : ''}`), body);
}
