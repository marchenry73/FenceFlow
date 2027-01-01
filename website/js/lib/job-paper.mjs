/* Paper from the office: the invoice and the work order for one job, as a page
   the browser prints or saves as a PDF.

   Each sheet carries only what its reader needs, the rule of the phone's
   JobDocument:
   - the INVOICE is the customer's bill: what was agreed, the extra work they
     signed for, what they have paid and what is left. No material lines and no
     buying prices.
   - the WORK ORDER is the crew's sheet: where, when, how to get in, what to
     build and what to bring. No money at all.

   The quote is not here: the customer's own quote page prints itself, with its
   terms, its expiry and its approval, and a second copy of that page would
   drift from it. Nor is the contract: its terms are kept on the phones only,
   and a contract with invented terms is worse than none.

   Pure: the page reads the rows and works out the money with its own rules
   (contractTotalOf, anchoredTotalOf, netPaid), then hands the figures here. */

import { layoutSvg, tapeWords } from './post-layout.mjs';

/** The invoice number, the same one the QuickBooks export writes. */
export const invoiceNo = (id) => 'FF-' + String(id ?? '').padStart(4, '0');

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Whether there is a bill to print, and its figures.
 *
 * job       the jobs row
 * total     what the job is billed against (the page's contractTotalOf)
 * kept      on a cancelled job, what the company keeps (cancelledKeptOf), or
 *           null when that is not known
 * accepted  the accepted price while one stands (anchoredTotalOf(job, [])),
 *           else null
 * extras    the signed orders added on top of the accepted price, as the
 *           billing rule says (coIsBilled): {description, signed_at, amount}
 * paid      net of refunds (netPaid)
 *
 * { ok:false, why } when there is none: 'notAgreed' (nothing accepted yet),
 * 'reapproval' (a drawing change withdrew the approval), 'keptUnknown' (a
 * cancelled job whose kept amount was never written), 'noPrice'.
 */
export function invoiceFigures({ job, total, kept = null, accepted = null, extras = [], paid = 0 }) {
  if (!job) return { ok: false, why: 'notAgreed' };
  let rows;
  if (job.cancelled_at) {
    if (kept == null || !Number.isFinite(Number(kept))) return { ok: false, why: 'keptUnknown' };
    total = cents(Math.max(0, Number(kept)));
    rows = [{ key: 'paperRowKept', amount: total }];
  } else {
    if (job.reapproval_required_at) return { ok: false, why: 'reapproval' };
    const agreed = !!(job.signed_at || job.quote_approved_at) || job.status === 'ACCEPTED' || job.status === 'COMPLETED';
    if (!agreed) return { ok: false, why: 'notAgreed' };
    total = cents(total);
    if (!(total > 0.005)) return { ok: false, why: 'noPrice' };
    rows = [{ key: 'paperRowPrice', amount: total }];
    if (accepted != null) {
      const more = (extras || []).map(o => ({ text: String(o.description || '').trim(), on: o.signed_at || null, amount: cents(o.amount) }));
      const sum = cents(Number(accepted) + more.reduce((s, o) => s + o.amount, 0));
      // The rows must add up to the total under them. When they would not, the
      // total alone is printed: a bill whose lines disagree with its sum is
      // one the customer is right to question.
      if (more.length && Math.abs(sum - total) < 0.01) rows = [{ key: 'paperRowAgreed', amount: cents(accepted) }, ...more];
    }
  }
  paid = cents(Math.max(0, Number(paid) || 0));
  return { ok: true, rows, total, paid, balance: cents(total - paid) };
}

/* ---------- the page ---------- */

const STYLE = `
  @page{size:letter;margin:14mm 14mm 16mm}
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  html,body{background:#fff;color:#111;margin:0}
  body{font:12.5px/1.45 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:24px;max-width:820px;margin:0 auto}
  header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #1E2A3D;padding-bottom:12px;margin-bottom:16px}
  .co{display:flex;gap:12px;align-items:center;min-width:0}
  .co img{max-height:54px;max-width:150px;object-fit:contain}
  .co b{font-size:18px;display:block;overflow-wrap:anywhere}
  .doc{text-align:right;flex:none}
  .doc h1{margin:0;font-size:22px;letter-spacing:.04em;color:#1E2A3D;text-transform:uppercase}
  .muted{color:#555}
  h2{font-size:13px;color:#1E2A3D;text-transform:uppercase;letter-spacing:.06em;margin:18px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:4px 24px}
  .grid div{overflow-wrap:anywhere}
  .label{color:#666;font-size:11px;display:block}
  /* A window opened blank renders in quirks mode, where a table does not take
     the page's font: it is given it here. */
  table{width:100%;border-collapse:collapse;font:inherit}
  td,th{padding:6px 4px;border-bottom:1px solid #ddd;vertical-align:top;text-align:left;overflow-wrap:anywhere}
  th{font-size:11px;color:#555;font-weight:600;border-bottom:1px solid #999}
  .num{text-align:right;white-space:nowrap}
  tr.total td{border-top:2px solid #111;border-bottom:none;font-weight:700;font-size:14px}
  tr.due td{font-weight:700;font-size:15px}
  .note{background:#f4f4f4;border-left:3px solid #1E2A3D;padding:8px 10px;margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
  .sign{display:grid;grid-template-columns:2fr 1fr;gap:24px;margin-top:36px}
  .sign div{border-top:1px solid #111;padding-top:4px;color:#555;font-size:11px}
  footer{margin-top:28px;color:#666;font-size:11px;text-align:center}
  li{margin:2px 0}
  svg{display:block;margin:6px 0;break-inside:avoid}
  .posts{margin:10px 0}
  .posts p{margin:4px 0;break-inside:avoid;overflow-wrap:anywhere}
  .weekday h2{break-after:avoid}
  .weekday tr{break-inside:avoid}
  @media print{body{padding:0}}
`;

function head(m, fx, title) {
  const { esc, t } = fx;
  const c = m.company || {};
  const contact = [c.phone, c.email].filter(Boolean).map(esc).join(' · ');
  return `<header>
  <div class="co">${c.logo ? `<img src="${esc(c.logo)}" alt="">` : ''}
    <div><b>${esc(c.name || '')}</b>${contact ? `<span class="muted">${contact}</span>` : ''}</div></div>
  <div class="doc"><h1>${esc(title)}</h1>
    ${m.ref ? `<div>${esc(t('paperNo', m.ref))}</div>` : ''}
    <div class="muted">${esc(t('paperDated', m.printedOn))}</div></div>
</header>`;
}

const field = (label, value, esc) => value ? `<div><span class="label">${esc(label)}</span>${esc(value)}</div>` : '';

function sidesTable(sides, fx) {
  const { esc, t } = fx;
  if (!sides || !sides.length) return `<p class="muted">${esc(t('paperNoSides'))}</p>`;
  return `<table><thead><tr><th>${esc(t('paperColSide'))}</th><th>${esc(t('paperColWhat'))}</th><th class="num">${esc(t('paperColLength'))}</th></tr></thead><tbody>${
    sides.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.what)}${s.gates ? ` · ${esc(s.gates)}` : ''}</td><td class="num">${esc(s.feet)}</td></tr>`).join('')
  }</tbody></table>`;
}

/** Where the posts go: the plan with its letters, then each side's marks. '' when nothing was measured. */
function postsBlock(posts, fx) {
  const { esc, t } = fx;
  if (!posts || !posts.layout.runs.length) return '';
  const { layout, names } = posts, tape = tapeWords;
  return `<h2>${esc(t('paperPosts'))}</h2>
<p class="muted">${esc(t('paperPostsHow'))}</p>
${layoutSvg(layout)}
${layout.runs.map(r => `<div class="posts"><b>${esc(names[r.id] || '')}</b> <span class="muted">${esc(t('paperPostsCount', r.posts))}</span>${
    r.sides.map(s => `<p>${esc(t('paperPostsSide', s.from, s.to, tape(s.feet)))}<br><b>${
      s.marks.map(m => esc(m.atGate ? t('paperPostsGate', tape(m.feet)) : tape(m.feet))).join(' · ')}</b>${
      s.shorts.length ? `<br>${esc(t('paperPostsShort', s.shorts.map(tape).join(', ')))}` : ''}</p>`).join('')}${
    r.gateOnWall ? `<p class="muted">${esc(t('paperPostsWall'))}</p>` : ''}</div>`).join('')}`;
}

function page(lang, title, body) {
  return `<!DOCTYPE html><html lang="${lang === 'es' || lang === 'fr' ? lang : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<title>${title}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

/** For the week's sheet (week-sheet.mjs): the same paper, with no number on it. */
export { head as paperHead, page as paperPage };

/**
 * The customer's bill. m: {lang, company:{name, phone, email, logo}, ref,
 * printedOn, customer:{name, address, phone, email}, sides:[{name, what, feet,
 * gates}], fig: invoiceFigures(...) with ok, cancelled}
 * fx: {t, esc, money, day}
 */
export function invoiceHtml(m, fx) {
  const { esc, t, money, day } = fx;
  const f = m.fig, cu = m.customer || {};
  const rows = f.rows.map(r => `<tr><td>${esc(r.key ? t(r.key) : t('paperRowExtra', r.text || t('jobCoNoDescription'), r.on ? day(r.on) : ''))}</td><td class="num">${esc(money(r.amount))}</td></tr>`).join('');
  const owed = f.balance < -0.005
    ? `<tr class="due"><td>${esc(t('paperOwedBack'))}</td><td class="num">${esc(money(-f.balance))}</td></tr>`
    : `<tr class="due"><td>${esc(t('paperBalanceDue'))}</td><td class="num">${esc(money(Math.max(0, f.balance)))}</td></tr>`;
  const body = `${head(m, fx, t('paperInvoice'))}
<div class="grid">
  ${field(t('paperBillTo'), cu.name, esc)}${field(t('paperJobAt'), cu.address, esc)}
  ${field(t('jobLabelPhone'), cu.phone, esc)}${field(t('jobLabelEmail'), cu.email, esc)}
</div>
<h2>${esc(t('paperScope'))}</h2>
${sidesTable(m.sides, fx)}
<h2>${esc(t('paperAmounts'))}</h2>
<table><tbody>${rows}
<tr class="total"><td>${esc(t('paperTotal'))}</td><td class="num">${esc(money(f.total))}</td></tr>
<tr><td>${esc(t('paperPaid'))}</td><td class="num">${esc(money(f.paid))}</td></tr>
${owed}</tbody></table>
${f.balance > 0.005 && m.company && m.company.name ? `<p class="note">${esc(t('paperPayNote', m.company.name.replace(/\.$/, '')))}</p>` : ''}
<footer>${esc(t('paperThanks'))}</footer>`;
  return page(m.lang, esc(`${t('paperInvoice')} ${m.ref}${cu.name ? ' - ' + cu.name : ''}`), body);
}

/**
 * The crew's sheet. m: {lang, company, ref, printedOn, customer:{name, address,
 * phone, second}, access, when, lead, locate:{ticket, digAfter, expires,
 * notRequired}, permit, sides, materials:[{name, qty, unit}], materialsUnread,
 * posts:{layout: postLayout(...), names:{run id: its name}}, punch:[text]}
 * fx: {t, esc, qty}
 */
export function workOrderHtml(m, fx) {
  const { esc, t } = fx;
  const cu = m.customer || {}, lo = m.locate || {};
  const locate = lo.notRequired ? t('paperLocateNone')
    : [lo.ticket && t('paperLocateTicket', lo.ticket), lo.digAfter && t('paperLocateDig', lo.digAfter),
       lo.expires && t('paperLocateExpires', lo.expires)].filter(Boolean).join(' · ');
  const mats = m.materialsUnread ? `<p class="note">${esc(t('paperMatsUnread'))}</p>`
    : !m.materials || !m.materials.length ? `<p class="muted">${esc(t('paperNoMats'))}</p>`
    : `<table><thead><tr><th>${esc(t('paperColItem'))}</th><th class="num">${esc(t('paperColQty'))}</th></tr></thead><tbody>${
      m.materials.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${esc(fx.qty(x.qty))}${x.unit ? ' ' + esc(x.unit) : ''}</td></tr>`).join('')}</tbody></table>`;
  const body = `${head(m, fx, t('paperWorkOrder'))}
<div class="grid">
  ${field(t('jobLabelCustomerName'), cu.name, esc)}${field(t('jobLabelAddress'), cu.address, esc)}
  ${field(t('jobLabelPhone'), cu.phone, esc)}${field(t('jobLabelSecondPhone'), cu.second, esc)}
  ${field(t('paperWhen'), m.when, esc)}${field(t('paperLead'), m.lead, esc)}
  ${field(t('paperLocate'), locate, esc)}${field(t('paperPermit'), m.permit, esc)}
</div>
${m.access ? `<h2>${esc(t('jobLabelSiteAccess'))}</h2><p class="note">${esc(m.access)}</p>`
  : m.accessUnread ? `<h2>${esc(t('jobLabelSiteAccess'))}</h2><p class="note">${esc(t('paperAccessUnread'))}</p>` : ''}
<h2>${esc(t('paperBuild'))}</h2>
${sidesTable(m.sides, fx)}
<h2>${esc(t('paperBring'))}</h2>
${mats}
${postsBlock(m.posts, fx)}
${m.punch && m.punch.length ? `<h2>${esc(t('paperPunch'))}</h2><ul>${m.punch.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
<div class="sign"><div>${esc(t('paperSignDone'))}</div><div>${esc(t('paperSignDate'))}</div></div>`;
  return page(m.lang, esc(`${t('paperWorkOrder')} ${m.ref}${cu.address ? ' - ' + cu.address : ''}`), body);
}
