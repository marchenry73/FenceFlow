// THE OFFICE PRINTS AN INVOICE AND A WORK ORDER (owner's list, office 8).
//
// What can go wrong is a bill at the wrong price, or prices on the crew's
// sheet. So: the invoice bills what the job sheet, the phone and the pay link
// bill (the server's billableTotal), its lines add up to its total, a job with
// no agreed price gets no bill, typed text cannot become markup, and the work
// order carries no money at all.
//
// The page's own functions run here against stand-ins for its rows. No network.
//
// Run:  node --test tests/a692-paper-from-the-office.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invoiceNo, invoiceFigures, invoiceHtml, workOrderHtml } from "../website/js/lib/job-paper.mjs";
import { billableTotal } from "../supabase/functions/_shared/quote-deposit.ts";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SRC = readFileSync("website/dashboard.html", "utf8");
const grab = (name) => {
  let start = SRC.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const i = SRC.indexOf("{", SRC.indexOf(")", start));
  return SRC.slice(start, SRC.indexOf("\n}", i) + 2);
};

const t = (key, ...args) => { let i = 0; return (en[key] || key).replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m)); };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0);
const fx = { t, esc, money, day: (s) => String(s).slice(0, 10), qty: (n) => String(n) };

const SIGNED = "2026-12-01T12:00:00Z", LATER = "2026-12-05T12:00:00Z", BEFORE = "2026-11-20T12:00:00Z";
const job = (over = {}) => ({ id: 12, sync_id: "job-1", status: "ACCEPTED", contract_total: 6400, accepted_total: 5000,
  signed_at: SIGNED, quote_approved_at: null, reapproval_required_at: null, cancelled_at: null, cancellation_retained: null,
  amount_paid: 1000, refunded_amount: 0, deleted_at: null, ...over });
const order = (over = {}) => ({ sync_id: "co-1", job_sync_id: "job-1", description: "Extra gate", additional_cost: 900,
  signed_at: LATER, in_accepted_total: false, deleted_at: null, ...over });

// The page's own money functions and the invoice's wiring, with its globals stood in.
function page({ j, orders = [], extrasRead = true, warnings = [] }) {
  const body = ["stampMs", "anchoredTotalOf", "billableTotalOf", "netPaid", "cancelledKeptOf", "coIsBilled", "jobInvoiceFigures"]
    .map(grab).join("\n");
  const make = new Function("invoiceFigures", "openJob", "jobExtras", "loadWarnings", "orders",
    `const anchorOrdersOf = j => j && j.accepted_total != null ? orders.filter(o => o.job_sync_id === j.sync_id) : [];
     const contractTotalOf = j => billableTotalOf(j, anchorOrdersOf(j)) ?? 0;
     ${body}
     return () => jobInvoiceFigures(openJob);`);
  return make(invoiceFigures, j, { sid: extrasRead ? j.sync_id : "other", orders, ordersUnread: false }, warnings, orders)();
}
const server = (j, orders) => billableTotal({ contractTotal: j.contract_total, acceptedTotal: j.accepted_total,
  signedAt: j.signed_at, quoteApprovedAt: j.quote_approved_at, reapprovalRequiredAt: j.reapproval_required_at,
  changeOrders: orders.map((o) => ({ signedAt: o.signed_at, additionalCost: o.additional_cost, inAcceptedTotal: o.in_accepted_total, deletedAt: o.deleted_at })) });

test("the invoice number is the QuickBooks export's", () => {
  assert.equal(invoiceNo(12), "FF-0012");
  assert.match(SRC, /'FF-'\+String\(j\.id\)\.padStart\(4,'0'\)/);
});

test("the invoice bills what the server bills, and its lines add up", () => {
  const cases = [
    { j: job(), orders: [] },
    { j: job(), orders: [order()] },                                           // signed after: on top
    { j: job(), orders: [order({ in_accepted_total: true })] },                // inside the accepted price
    { j: job(), orders: [order({ signed_at: BEFORE })] },                      // signed before acceptance
    { j: job(), orders: [order({ signed_at: null })] },                        // not signed: no money
    { j: job(), orders: [order(), order({ sync_id: "co-2", description: "Second", additional_cost: 250.5 })] },
    { j: job({ accepted_total: null }), orders: [order()] },                   // no accepted price: the job's total
  ];
  for (const { j, orders } of cases) {
    const f = page({ j, orders });
    assert.equal(f.ok, true);
    assert.equal(f.total, server(j, orders), JSON.stringify(orders));
    const sum = f.rows.reduce((s, r) => s + r.amount, 0);
    assert.ok(Math.abs(sum - f.total) < 0.005, "rows add up");
    assert.equal(f.paid, 1000);
    assert.equal(f.balance, Math.round((f.total - 1000) * 100) / 100);
  }
  const two = page({ j: job(), orders: [order()] });
  assert.deepEqual(two.rows.map((r) => r.amount), [5000, 900]);
  assert.equal(two.rows[1].text, "Extra gate");
  // The page asks the billing rule which orders are on top of the price.
  assert.match(grab("jobInvoiceFigures"), /o\.signed_at && coIsBilled\(o\)/);
});

test("lines that would not add up give way to the total alone", () => {
  // An order already inside the accepted price, handed over as if on top.
  const f = invoiceFigures({ job: job(), total: 5000, accepted: 5000, extras: [{ description: "Gate", signed_at: LATER, amount: 900 }], paid: 0 });
  assert.deepEqual(f.rows, [{ key: "paperRowPrice", amount: 5000 }]);
  assert.equal(f.total, 5000);
});

test("no agreed price, no bill", () => {
  assert.equal(page({ j: job({ status: "SENT", signed_at: null, accepted_total: null }) }).why, "notAgreed");
  assert.equal(page({ j: job({ reapproval_required_at: LATER }) }).why, "reapproval");
  assert.equal(page({ j: job({ accepted_total: null, contract_total: 0 }) }).why, "noPrice");
  // Change orders not read: extra work could be left off.
  assert.equal(page({ j: job(), extrasRead: false }).why, "ordersUnread");
  assert.equal(page({ j: job(), warnings: ["lwOrders"] }).why, "ordersUnread");
});

test("a cancelled job is billed what was kept, and an overpayment is owed back", () => {
  const kept = page({ j: job({ cancelled_at: LATER, cancellation_retained: 300 }) });
  assert.equal(kept.total, 300);
  assert.equal(kept.balance, -700);
  assert.match(invoiceHtml({ lang: "en", company: { name: "Acme" }, ref: "FF-0012", printedOn: "x", sides: [], customer: {}, fig: kept }, fx), /Owed back to you/);
  assert.equal(page({ j: job({ cancelled_at: LATER, cancellation_retained: null }) }).why, "keptUnknown");
});

test("typed text cannot become markup", () => {
  const bad = '<img src=x onerror="alert(1)">';
  const fig = invoiceFigures({ job: job(), total: 5900, accepted: 5000, extras: [{ description: bad, signed_at: LATER, amount: 900 }], paid: 0 });
  const html = invoiceHtml({ lang: "en", company: { name: bad, phone: bad, logo: 'x" onload="alert(1)' }, ref: "FF-0012", printedOn: "d",
    sides: [{ name: bad, what: bad, feet: "10 ft", gates: "" }], customer: { name: bad, address: bad, phone: bad, email: bad }, fig }, fx);
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /" onload="/);
  const wo = workOrderHtml({ lang: "en", company: {}, ref: "FF-0012", printedOn: "d", customer: { name: bad }, access: bad,
    sides: [], materials: [{ name: bad, qty: 2, unit: bad }], punch: [bad], locate: {} }, fx);
  assert.doesNotMatch(wo, /<img src=x/);
});

test("the work order has no money on it", () => {
  const wo = workOrderHtml({ lang: "en", company: { name: "Acme", phone: "555" }, ref: "FF-0012", printedOn: "d",
    customer: { name: "Pat", address: "1 Main St", phone: "555-1", second: "555-2" }, access: "Gate code 1234, dog",
    when: "Dec 20", lead: "Sam", locate: { ticket: "A1", digAfter: "Dec 18" }, permit: "P-9",
    sides: [{ name: "Back", what: "Wood · Cedar", feet: "80 ft", gates: "1 gate" }],
    materials: [{ name: "Post 4x4", qty: 12, unit: "ea" }], punch: ["Rehang gate"] }, fx);
  assert.doesNotMatch(wo, /\$/);
  for (const s of ["Gate code 1234, dog", "Post 4x4", "Rehang gate", "Ticket A1", "80 ft", "555-2"]) assert.ok(wo.includes(s), s);
  // A gate code that could not be read is said, not left off without a word.
  const blind = workOrderHtml({ lang: "en", company: {}, ref: "FF-1", printedOn: "d", customer: {}, sides: [], locate: {}, accessUnread: true }, fx);
  assert.ok(blind.includes(en.paperAccessUnread));
  // They are not on the job list's rows: the page takes them from the sheet's own read.
  assert.match(grab("printJobPaper"), /\$\('j_site_access'\)\.value/);
  // The page hands it the materials without prices: orderLines writes name, unit and quantity only.
  assert.match(grab("printJobPaper"), /orderLines\(\[j\], items, runs, \[\]\)/);
});

test("the page wires both buttons, the invoice only for money", () => {
  const show = SRC.slice(SRC.indexOf("async function showJob("), SRC.indexOf("async function showJob(") + 6000);
  assert.match(show, /\$\('j_paper_invoice'\)\.style\.display = canSeeMoney\(\)/);
  const fn = grab("printJobPaper");
  assert.match(fn, /kind === 'invoice' && !canSeeMoney\(\)\) return/);
  assert.match(fn, /jobSheetEdited\(\)/);
  // The window is opened before anything is awaited, or a browser blocks it.
  assert.ok(fn.indexOf("window.open(") < fn.indexOf("await "));
});

test("every word is there in Spanish and French", () => {
  const keys = Object.keys(en).filter((k) => k.startsWith("paper"));
  assert.ok(keys.length > 40);
  const SRCS = SRC + readFileSync("website/js/lib/job-paper.mjs", "utf8");
  for (const k of keys) {
    assert.ok(es[k] && fr[k], k);
    assert.equal((es[k].match(/%s/g) || []).length, (en[k].match(/%s/g) || []).length, k);
    assert.equal((fr[k].match(/%s/g) || []).length, (en[k].match(/%s/g) || []).length, k);
  }
  for (const why of ["notAgreed", "reapproval", "keptUnknown", "noPrice", "ordersUnread"]) assert.ok(en["paperNot_" + why], why);
  for (const k of ["paperRowPrice", "paperRowAgreed", "paperRowKept"]) assert.ok(SRCS.includes(k), k);
});
