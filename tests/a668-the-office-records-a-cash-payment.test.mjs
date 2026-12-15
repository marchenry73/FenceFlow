// THE OFFICE WRITES DOWN CASH, A CHECK OR A TRANSFER.
//
// Only the phone could. The office could set "Paid in full" by hand, which put
// no payment anywhere: the paid figure and every report stayed at zero.
//
// Runs the page's own functions against a made-up job and ledger. No network.
//   node --test tests/a668-the-office-records-a-cash-payment.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const d = (s) => (s ? new Date(s) : null);
const localDayInput = (s) => { const x = new Date(s), p = (n) => String(n).padStart(2, "0"); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`; };
const pure = load(["handPaymentOf", "samePaymentAlready", "statusAfterPayment"], { d, localDayInput });
const NOW = new Date("2026-12-15T09:00");
const FORM = { amount: "1250.5", method: "CHECK", date: "2026-12-10", ref: " 1042 " };
const problem = (change) => pure.handPaymentOf({ ...FORM, ...change }, NOW).problem;

test("a filled form is one payment, on the day it was received", () => {
  assert.deepEqual({ ...pure.handPaymentOf(FORM, NOW).row }, { amount: 1250.5, method: "CHECK",
    received_at: new Date("2026-12-10T12:00").toISOString(), reference: "1042" });
  assert.equal(pure.handPaymentOf({ ...FORM, date: "2026-12-15" }, NOW).row.received_at, NOW.toISOString(), "today before noon is now, not later today");
});

test("no amount, nothing, less than nothing, no day and a day to come are refused", () => {
  assert.deepEqual([problem({ amount: "" }), problem({ amount: "0" }), problem({ amount: "-50" }), problem({ amount: "0.001" }),
    problem({ date: "" }), problem({ date: "2026-12-16" })],
  ["payRecAmountRequired", "payRecAmountRequired", "payRecAmountRequired", "payRecAmountRequired", "payRecDateRequired", "payRecNotYet"]);
});

test("the status only goes up", () => {
  const s = pure.statusAfterPayment;
  assert.deepEqual([s(500, 2000, "UNPAID"), s(2000, 2000, "DEPOSIT_PAID"), s(500, 2000, "PAID_IN_FULL"), s(500, 0, "UNPAID"), s(0, 2000, "UNPAID")],
    ["DEPOSIT_PAID", "PAID_IN_FULL", "PAID_IN_FULL", "DEPOSIT_PAID", "UNPAID"]);
});

/** Opens the form on a $2,000 job, fills it, presses Add `presses` times.
    The stand-in database adds the ledger up itself, as the real one does. */
async function run({ ledger = [], lose = 0, refuse = null, ledgerDown = false, statusDown = false, yes = true, presses = 1,
  perms = ["REQUEST_PAYMENT", "RECORD_MONEY"], role = "OWNER", form = {}, job = {}, meanwhile = null } = {}) {
  const els = {}, msgs = [], asked = [], rows = ledger.map((r) => ({ ...r }));
  let reloads = 0, lost = lose, n = 0;
  const $ = (id) => (els[id] ??= { value: "", style: {}, disabled: false, textContent: "", className: "", focus() {}, classList: { contains: () => true } });
  const server = { id: 7, payment_status: "UNPAID", ...job };
  const sums = () => ({ amount_paid: rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0),
    refunded_amount: -rows.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0) });
  Object.assign(server, sums());
  const openJob = { ...server, sync_id: "J1", contract: 2000 };
  const answer = (table, op, body, eq) => {
    if (table === "payment_records" && op === "select") return ledgerDown ? { data: null, error: { message: "down" } } : { data: rows.filter((r) => eq.job_sync_id === "J1").map((r) => ({ ...r })), error: null };
    if (table === "payment_records" && op === "insert") {
      if (refuse) return { error: refuse };
      if (rows.some((r) => r.sync_id === body.sync_id)) return { error: { code: "23505", message: "duplicate" } };
      rows.push({ ...body });
      if (lost-- > 0) throw new TypeError("Failed to fetch");
      return { error: null };
    }
    if (table === "payment_records") { Object.assign(rows.find((r) => r.sync_id === eq.sync_id && eq.company_id === "C1"), body); return { error: null }; }
    if (op === "select") { const now = { ...sums(), payment_status: server.payment_status }; if (meanwhile) server.payment_status = meanwhile; return { data: now, error: null }; }
    if (statusDown) throw new TypeError("Failed to fetch");
    if (eq.payment_status !== server.payment_status) return { data: [], error: null };
    Object.assign(server, body);
    return { data: [{ payment_status: server.payment_status }], error: null };
  };
  const from = (table) => {
    let op = "select", body, eq = {};
    const q = { select: () => q, insert: (b) => { op = "insert"; body = b; return q; }, update: (b) => { op = "update"; body = b; return q; },
      eq: (k, v) => { eq[k] = v; return q; }, is: () => q, maybeSingle: () => q,
      then: (ok, no) => Promise.resolve().then(() => answer(table, op, body, eq)).then(ok, no) };
    return q;
  };
  const netPaid = (j) => Math.max(0, (j.amount_paid || 0) - (j.refunded_amount || 0));
  const page = load(["canRecordPayment", "handPaymentOf", "samePaymentAlready", "statusAfterPayment", "resetPayRec", "openPayRec", "savePayRec", "followPayment", "repaintAfterPayment"], {
    $, d, localDayInput, openJob, netPaid, owedAgainstOf: (j) => j.contract, stillOwed: (j, t) => Math.max(0, t - netPaid(j)),
    canSeeMoney: () => role !== "CREW", canEdit: () => ["OWNER", "MANAGER"].includes(role), hasPerm: (p) => perms.includes(p),
    profile: { company_id: "C1", full_name: "Olive" }, crypto: { randomUUID: () => "PAY-" + ++n }, db: { from },
    tr: (k, ...a) => [k, ...a].join("|"), money: (x) => "$" + Number(x).toFixed(2), dateLocale: () => "en-US", plainError: (s) => s,
    msg: (id, text, kind) => { if (text) msgs.push([id, text, kind]); }, ask: async (q) => { asked.push(q.title); return yes; },
    loadAll: async () => { reloads++; }, paintJobReadouts() {}, renderJobHeader() {}, renderReadiness() {}, paintJobLedger() {},
  });
  Object.assign($("j_payment_status"), { value: server.payment_status, filledWith: server.payment_status });
  page.resetPayRec();
  const offered = els.payRecOpen.style.display !== "none";
  page.openPayRec();
  const prefilled = $("payRecAmount").value;
  for (const [k, v] of Object.entries({ payRecAmount: "500", ...form })) $(k).value = v;
  for (let i = 0; i < presses; i++) await page.savePayRec();
  return { els, rows, msgs, asked, reloads, server, openJob, offered, prefilled, open: els.payRecForm?.style.display === "block" };
}

test("Add writes one payment to this job and company, and the job follows it", async () => {
  const w = await run();
  assert.equal(w.prefilled, "2000.00", "what is owed is filled in");
  assert.equal(w.rows.length, 1);
  const { received_at, ...row } = w.rows[0];
  assert.ok(Math.abs(new Date(received_at) - Date.now()) < 60000);
  assert.deepEqual({ ...row }, { amount: 500, method: "CASH", reference: "", sync_id: "PAY-1", company_id: "C1", job_sync_id: "J1", note: "", recorded_by: "Olive" });
  assert.deepEqual([w.server.payment_status, w.openJob.payment_status, w.openJob.amount_paid], ["DEPOSIT_PAID", "DEPOSIT_PAID", 500]);
  assert.deepEqual([w.els.j_payment_status.value, w.els.j_payment_status.filledWith], ["DEPOSIT_PAID", "DEPOSIT_PAID"], "Save changes will not put the old status back");
  assert.deepEqual(w.msgs, [["payRecMsg", "payRecSaved|$500.00", "ok"]]);
  assert.deepEqual([w.open, w.reloads, w.asked.length], [false, 1, 0]);
});

test("a second payment is added to the first, and the last one settles the job", async () => {
  const w = await run({ ledger: [{ sync_id: "A", amount: 500, received_at: "2026-01-02T12:00:00Z" }], job: { payment_status: "DEPOSIT_PAID" }, form: { payRecAmount: "1500" } });
  assert.deepEqual([w.openJob.amount_paid, w.server.payment_status], [2000, "PAID_IN_FULL"]);
});

test("a lost reply keeps the form, and pressing again does not count the money twice", async () => {
  const w = await run({ lose: 1, presses: 2 });
  assert.deepEqual(w.msgs[0], ["payRecMsg", "errNetwork", "err"]);
  assert.equal(w.rows.length, 1);
  assert.equal(w.asked.length, 0, "its own first try is not somebody else's payment");
  assert.equal(w.openJob.amount_paid, 500);
});

test("the same money twice, and more than is owed, are asked about; No writes nothing", async () => {
  const card = { sync_id: "stripe-1", amount: 500, received_at: new Date().toISOString() };
  const twin = await run({ ledger: [card], yes: false });
  assert.deepEqual([twin.asked, twin.rows.length, twin.open, twin.els.payRecSave.disabled], [["payRecTwinTitle"], 1, true, false]);
  assert.equal((await run({ ledger: [card] })).rows.length, 2);
  const over = await run({ form: { payRecAmount: "20000" }, yes: false });
  assert.deepEqual([over.asked, over.rows.length], [["payRecOverTitle"], 0]);
});

test("a list of payments that could not be read is not an empty one: nothing is written", async () => {
  const w = await run({ ledgerDown: true });
  assert.deepEqual([w.rows.length, w.msgs, w.open], [0, [["payRecMsg", "down", "err"]], true]);
});

test("a refusal is shown and what was typed stays", async () => {
  const w = await run({ refuse: { code: "42501", message: "not allowed" } });
  assert.deepEqual([w.msgs, w.open, w.els.payRecAmount.value, w.reloads], [[["payRecMsg", "not allowed", "err"]], true, "500", 0]);
});

test("once the money is in, trouble with the status never says it failed", async () => {
  const w = await run({ statusDown: true });
  assert.equal(w.rows.length, 1);
  assert.deepEqual(w.msgs, [["payRecMsg", "payRecSaved|$500.00 payRecReload", "info"]]);
  assert.equal(w.open, false);
});

test("a status somebody changed in between is left as it is", async () => {
  const w = await run({ meanwhile: "PAID_IN_FULL" });
  assert.equal(w.server.payment_status, "PAID_IN_FULL");
});

test("somebody who may take payments but not set the status does not try to", async () => {
  const w = await run({ perms: ["REQUEST_PAYMENT"], role: "MANAGER" });
  assert.equal(w.rows.length, 1);
  assert.equal(w.server.payment_status, "UNPAID", "the database does it for them; this stand-in does not");
  assert.match(w.msgs[0][1], /payRecStatusLeft/);
});

test("a cancelled job's status is left alone", async () => {
  const w = await run({ job: { cancelled_at: "2026-12-01T00:00:00Z" } });
  assert.deepEqual([w.rows.length, w.server.payment_status, w.msgs[0][2]], [1, "UNPAID", "ok"]);
});

test("without the permission there is no button and no write", async () => {
  for (const who of [{ perms: [], role: "SALES" }, { role: "CREW" }]) {
    const w = await run(who);
    assert.deepEqual([w.offered, w.open, w.rows.length], [false, false, 0]);
  }
});

test("the sheet starts each job with the form shut, the buttons work, and the words are in all three languages", () => {
  assert.match(src, /rememberJobSheetFill\(\);\s+resetPayRec\(\);/);
  for (const [id, fn] of [["payRecOpen", "openPayRec"], ["payRecSave", "savePayRec"], ["payRecCancel", "resetPayRec"]]) {
    assert.ok(src.includes(`id="${id}"`), id);
    assert.ok(src.includes(`$('${id}').addEventListener('click', ${fn});`), id);
  }
  const TL = loadTL(), keys = Object.keys(TL.en).filter((k) => k.startsWith("payRec"));
  assert.ok(keys.length >= 22);
  for (const k of keys) for (const lang of ["es", "fr"]) {
    assert.ok(TL[lang][k], lang + " " + k);
    assert.notEqual(TL[lang][k], TL.en[k], lang + " " + k);
    assert.equal((TL[lang][k].match(/%s/g) || []).length, (TL.en[k].match(/%s/g) || []).length, lang + " " + k);
  }
});
