// a828: one customer's statement, from the customer page.
//
// What can go wrong: a sheet that asks for more or less than the invoice or the
// customer page says, a quote billed, a job left off without a word, another
// customer's job on it, or typed text becoming markup.
//
// The module runs here with the page's own money functions. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { statementOf, customerStatementHtml } from "../website/js/lib/statement.mjs";
import { jobsOfCustomer, nextJobFor } from "../website/js/lib/customer-page.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SRC = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const grab = (name) => {
  const start = SRC.indexOf("function " + name + "(");
  assert.ok(start >= 0, name);
  const body = SRC.indexOf("{", SRC.indexOf(")", start));
  const oneLine = SRC.slice(start, SRC.indexOf("\n", start));
  return oneLine.endsWith("}") ? oneLine : SRC.slice(start, SRC.indexOf("\n}", body) + 2);
};
const MONEY = SRC.slice(SRC.indexOf("function netPaid(j){"), SRC.indexOf("/** Why a job was cancelled"));
const contractTotalOf = (j) => j.contract_total ?? 0;
const rules = new Function("contractTotalOf", `${MONEY}\n${grab("customerMoney")}\nreturn { netPaid, cancelledKeptOf, customerMoney };`)(contractTotalOf);
const ask = { total: contractTotalOf, kept: rules.cancelledKeptOf, paid: rules.netPaid };

const t = (key, ...args) => { assert.ok(en[key], key); let i = 0; return en[key].replace(/%s/g, () => String(args[i++])); };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fx = { t, esc, money: (n) => "$" + Number(n || 0).toFixed(2), day: (s) => String(s).slice(0, 10) };

const job = (id, over = {}) => ({ id, sync_id: "J" + id, customer_name: "Ann Smith", phone: "555-010-4567", address: id + " Oak St", status: "ACCEPTED",
  signed_at: "2026-0" + id + "-01", contract_total: 1000, amount_paid: 0, refunded_amount: 0, ...over });
const pay = (id, amount, on = "2026-05-01") => ({ job_sync_id: "J" + id, amount, received_at: on });

test("the sheet and the customer page say the same, and its rows add up", () => {
  const jobs = [job(1, { amount_paid: 400 }), job(2, { status: "COMPLETED", contract_total: 500, amount_paid: 550, refunded_amount: 50 }),
    job(3, { contract_total: 2000, amount_paid: 300, cancelled_at: "x", cancellation_retained: 100 }), job(4, { status: "SENT", signed_at: null, contract_total: 700 }),
    job(5, { status: "DECLINED", signed_at: null, contract_total: 9000 })];
  const st = statementOf(jobs, [pay(1, 400), pay(2, 550), pay(2, -50), pay(3, 300)], ask), page = rules.customerMoney(jobs);
  assert.deepEqual([st.billed, st.paid, st.due, st.back], [1600, 1200, 600, 200]);
  assert.deepEqual([st.billed, st.paid, st.due, st.back], [page.sold, page.paid, page.owed, page.refund]);
  assert.deepEqual(st.jobs.map((r) => r.j.id), [1, 2, 3], "no quote is billed");
  assert.deepEqual([st.leftOut, st.markedPaid], [[], []]);
  assert.equal(st.payments.length, 4);
  const html = customerStatementHtml({ lang: "en", company: { name: "Acme" }, printedOn: "1/1/2027", customer: { name: "Ann Smith" }, st }, fx);
  for (const s of ["1 Oak St", "No. FF-0001", "Kept on cancellation", "$1600.00", "$600.00", "$200.00", "$-50.00", "Refund", "Owed back to you", "Acme"]) assert.ok(html.includes(s), s);
  assert.ok(!html.includes("4 Oak St") && !html.includes("9000"));
});

test("a job with no bill is named to the office, and one marked paid by hand is too", () => {
  const st = statementOf([job(1), job(2, { reapproval_required_at: "x" }), job(3, { cancelled_at: "x" }), job(4, { contract_total: 0 }),
    job(5, { status: "SENT", signed_at: null, amount_paid: 50 }), job(6, { payment_status: "PAID_IN_FULL", amount_paid: 900 }),
    job(7, { cancelled_at: "x", cancellation_retained: 0 }),
    // She said yes and then no: the yes is still on the job, its money is not asked for.
    job(8, { status: "DECLINED", contract_total: 9000 }), job(9, { status: "DECLINED", contract_total: 9000, amount_paid: 50 })], [], ask);
  assert.deepEqual(st.leftOut.map((x) => [x.j.id, x.why]), [[2, "reapproval"], [3, "keptUnknown"], [4, "noPrice"], [5, "notAgreed"], [9, "notAgreed"]]);
  assert.deepEqual(st.markedPaid.map((j) => j.id), [6]);
  assert.deepEqual(st.jobs.map((r) => r.j.id), [1, 6], "cancelled with nothing kept and nothing paid says nothing");
});

test("payments that do not add up to the sum are not listed", () => {
  const st = statementOf([job(1, { amount_paid: 400 })], [pay(1, 100), pay(9, 300)], ask);
  assert.equal(st.payments, null);
  const html = customerStatementHtml({ lang: "en", company: {}, printedOn: "d", customer: {}, st }, fx);
  assert.ok(!html.includes(en.custSecPayments));
  assert.ok(html.includes("$400.00"));
});

test("a company name that could not be read leaves no 'pay the balance due to .'", () => {
  const st = statementOf([job(1)], [], ask);
  const m = { lang: "en", printedOn: "d", customer: {}, st };
  assert.ok(customerStatementHtml({ ...m, company: { name: "Acme" } }, fx).includes("balance due to Acme."));
  assert.ok(customerStatementHtml({ ...m, company: { name: "Acme Co." } }, fx).includes("balance due to Acme Co. Q"), "one full stop");
  for (const company of [{ name: "" }, {}, null]) {
    const html = customerStatementHtml({ ...m, company }, fx);
    assert.ok(!html.includes("balance due to"), JSON.stringify(company));
    assert.ok(html.includes("$1000.00"), "the balance itself is still on it");
  }
});

test("typed text cannot become markup", () => {
  const bad = '<img src=x onerror="alert(1)">';
  const st = statementOf([job(1, { address: bad, amount_paid: 1 })], [pay(1, 1)], ask);
  assert.doesNotMatch(customerStatementHtml({ lang: "en", company: { name: bad }, printedOn: "d", customer: { name: bad, phone: bad, email: bad }, st }, fx), /<img src=x/);
});

function press({ jobs, payments = [], paid = true, money = true, warnings = [], blocked = false, openedOn = null }) {
  const seen = { said: [], html: null, opened: 0 };
  const given = { custPage: { job: openedOn || jobs[0], paid }, jobs, payments, jobsOfCustomer, nextJobFor, statementOf, customerStatementHtml, loadWarnings: warnings,
    canSeeMoney: () => money, contractTotalOf, cancelledKeptOf: rules.cancelledKeptOf, netPaid: rules.netPaid, custJobName: (j) => j.address,
    LANG: "en", tr: t, esc, money: fx.money, paperDay: fx.day, dateLocale: () => "en-US", msg: (_id, text, kind) => seen.said.push([text, kind]),
    window: { open: () => { seen.opened++; return blocked ? null : { document: { body: {} }, closed: false }; } },
    paperCompany: async () => ({ name: "Acme" }), showPaper: async (_w, html) => { seen.html = html; } };
  return new Function(...Object.keys(given), `return async ${grab("printStatement")}`)(...Object.values(given))().then(() => seen);
}

test("the button prints this customer's jobs only, and says what it left off", async () => {
  const seen = await press({ jobs: [job(1), job(2, { reapproval_required_at: "x" }), job(3, { payment_status: "PAID_IN_FULL" }),
    job(4, { customer_name: "Bob Jones", phone: "555-010-9999" })] });
  assert.ok(seen.html.includes("1 Oak St") && !seen.html.includes("4 Oak St"));
  const said = seen.said.at(-1)[0];
  assert.ok(said.includes("2 Oak St") && said.includes("3 Oak St") && !said.includes("1 Oak St"), said);
  assert.equal((await press({ jobs: [job(1)] })).said.at(-1)[0], "", "nothing left off, nothing said");
  const disputed = await press({ jobs: [job(1, { amount_paid: 400, dispute_opened_at: "x" })], payments: [pay(1, 100)] });
  assert.ok(disputed.html && disputed.said.at(-1)[0].includes("in dispute") && disputed.said.at(-1)[0].includes(en.stNoList));
  // The sheet was opened on a row that a reload has since replaced.
  const now = await press({ jobs: [job(1, { amount_paid: 400 })], payments: [pay(1, 400)], openedOn: job(1, { status: "SENT", signed_at: null }) });
  assert.ok(now.html.includes("$600.00"));
  const none = await press({ jobs: [job(2, { reapproval_required_at: "x" })] });
  assert.equal(none.html, null);
  assert.ok(none.said.at(-1)[0].includes("2 Oak St"), "why there is no sheet");
});

test("no sheet without the whole truth, or for a login without money", async () => {
  for (const [over, key] of [[{ paid: null }, "stWait"], [{ warnings: ["lwOrders"] }, "stUnread"], [{ warnings: ["lwJobs"] }, "stUnread"],
    [{ jobs: [job(1, { status: "SENT", signed_at: null })] }, "stNothing"], [{ blocked: true }, "paperBlocked"]]) {
    const seen = await press({ jobs: [job(1)], ...over });
    assert.deepEqual([seen.html, seen.said.at(-1)[0]], [null, en[key]], key);
  }
  const crew = await press({ jobs: [job(1)], money: false });
  assert.deepEqual([crew.html, crew.opened], [null, 0]);
  // Older payments not read: the sums stand (they are the job's own), the list is left off.
  const short = await press({ jobs: [job(1, { amount_paid: 400 })], paid: false });
  assert.ok(short.html.includes("$400.00") && !short.html.includes(en.custSecPayments));
});

test("the button is in the money panel, which only a money login sees", () => {
  const panel = SRC.slice(SRC.indexOf('id="custMoneyPanel"'), SRC.indexOf('id="custJobs"'));
  assert.match(panel, /id="custStatement"[^>]*data-t="stBtn"/);
  assert.match(SRC, /\$\('custStatement'\)\.addEventListener\('click', printStatement\)/);
  const fn = grab("printStatement");
  assert.ok(fn.indexOf("window.open(") < fn.indexOf("await "), "opened in the click itself");
});

test("every word is there in Spanish and French", () => {
  const keys = ["stBtn", "stTitle", "stColBilled", "stColLeft", "stRefund", "stPayNote", "stWait", "stUnread", "stNothing", "stLeftOut", "stMarkedPaid", "stDisputed", "stNoList"];
  for (const k of keys) for (const [name, lang] of [["es", es], ["fr", fr]]) {
    assert.ok(en[k] && lang[k], `${name} ${k}`);
    assert.equal((lang[k].match(/%s/g) || []).length, (en[k].match(/%s/g) || []).length, `${name} ${k}`);
  }
});
