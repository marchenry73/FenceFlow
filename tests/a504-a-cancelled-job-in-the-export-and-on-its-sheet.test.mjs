// A cancelled job: what QuickBooks is sent, what its sheet says, and what
// happens to the sheet the moment it is cancelled. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a504-a-cancelled-job-in-the-export-and-on-its-sheet.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const trFor = (lang) => (k, ...a) => { let i = 0; return String(DICT[lang][k] ?? k).replace(/%s/g, () => a[i++]); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (n) => "$" + Number(n || 0).toFixed(2);

const MONEY_FNS = ["netPaid", "cancelledKeptOf", "owedAgainstOf", "cancelledRefundDueOf"];
const CANCELLED_AT = "2026-12-01T12:00:00Z";
const job = (o = {}) => ({ id: 7, sync_id: "J1", customer_name: "Pat", status: "ACCEPTED", amount_paid: 500,
  refunded_amount: 0, contract: 5000, created_at: "2026-11-01T12:00:00Z", ...o });

async function invoices(...jobs) {
  const files = {};
  const page = load([...MONEY_FNS, "exportQuickBooks"], {
    jobs, payments: [], loadWarnings: [], ensureFullPayments: async () => {}, contractTotalOf: (j) => j.contract, jobBySync: () => null,
    downloadCsv: (name, head, rows) => { files[name] = rows; }, msg() {}, tr: trFor("en"), $: () => ({}),
  });
  await page.exportQuickBooks();
  return files["quickbooks-invoices.csv"].map((r) => [r[0], r[5]]);
}

test("QuickBooks is invoiced for what was kept on a cancelled job, not its contract", async () => {
  assert.deepEqual(await invoices(
    job(),
    job({ id: 8, cancelled_at: CANCELLED_AT, cancellation_retained: 120 }),
    job({ id: 9, cancelled_at: CANCELLED_AT, cancellation_retained: 0 }),
    job({ id: 10, cancelled_at: CANCELLED_AT, cancellation_retained: null }),
  ), [["FF-0007", "5000.00"], ["FF-0008", "120.00"]]);
});

function sheet(openJob, { lang = "en", seeMoney = true, refuse = null, reload = {}, switchTo = null } = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "", textContent: "", value: "" });
  $("j_cancel_code").value = "PRICE";
  const updates = [], said = [];
  const state = { jobs: [openJob] };
  const page = load([...MONEY_FNS, "paintCancelledNote", "showCancellationState", "cancelJob"], {
    $, esc, money, tr: trFor(lang), dateLocale: () => "en-US", hasPerm: () => seeMoney, canEdit: () => true,
    paintCancelTodos() {}, paintCancelCodes() {}, cancelCodeWord: String, CANCEL_CODES: ["PRICE"], // run in a601
    ask: async () => true, cancelAsks: [], plainError: (m) => m, msg: (_id, text) => said.push(text), state,
    closeCancelledLinks: async () => {}, // run for real in a505
    db: {
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: () => ({ update: (row) => ({ eq: (_c, id) => ({ is: () => ({ select: async () => {
        updates.push({ id, row }); return { data: refuse ? null : [{ id }], error: refuse }; } }) }) }) }),
    },
    repaintJobSheetForLang() {}, loadCancelledLinks: async () => {}, // run in a507
  }, `let openJob = state.jobs[0], jobs = state.jobs;
      async function loadAll(){ jobs = jobs.map(j => ({ ...j, ...state.row, ...state.reload })); if (state.switchTo) openJob = state.switchTo; }`,
  { openJob: "() => openJob" });
  state.reload = reload;
  state.switchTo = switchTo;
  return { page, els, updates, said, note: () => els.jobCancelledNote?.innerHTML ?? "" };
}

test("the sheet of a cancelled job shows kept, paid and refund, in every language", () => {
  for (const lang of ["en", "es", "fr"]) {
    const s = sheet(job({ cancelled_at: CANCELLED_AT, cancellation_retained: 120, cancellation_reason: "<b>Moved</b>" }), { lang });
    s.page.showCancellationState();
    for (const [k, v] of [["cancelKept", "$120.00"], ["cancelPaid", "$500.00"], ["cancelRefund", "$380.00"]]) {
      assert.match(s.note(), new RegExp(`${esc(DICT[lang][k])}</td><td[^>]*>\\${v}`), `${lang} ${k}`);
    }
    assert.ok(s.note().includes("&lt;b&gt;Moved"), "the typed reason is escaped");
    assert.equal(s.els.jobCancelBox.style.display, "none");
  }
});

test("no figures without a kept amount, or without permission to see money", () => {
  const gone = { cancelled_at: CANCELLED_AT, cancellation_retained: 120 };
  for (const [j, o] of [[job({ ...gone, cancellation_retained: null }), {}], [job(gone), { seeMoney: false }]]) {
    const s = sheet(j, o);
    s.page.showCancellationState();
    assert.match(s.note(), /^Cancelled on /);
    assert.ok(!s.note().includes("$"));
  }
});

test("cancelling puts the button away at once, with the server's figure", async () => {
  const s = sheet(job({ customer_name: "typed but not saved" }), { reload: { cancelled_at: CANCELLED_AT, cancellation_retained: 120 } });
  await s.page.cancelJob();
  assert.equal(s.updates.length, 1);
  assert.equal(s.els.jobCancelBox.style.display, "none");
  assert.match(s.note(), /\$380\.00/);
  assert.equal(s.page.openJob().cancelled_at, CANCELLED_AT);
  assert.equal(s.said.at(-1), DICT.en.cancelDone, "the confirmation is still on screen");
});

test("a refused cancellation changes nothing on the sheet", async () => {
  const s = sheet(job(), { refuse: { message: "no" } });
  await s.page.cancelJob();
  assert.equal(s.page.openJob().cancelled_at, undefined);
  assert.equal(s.els.jobCancelBox, undefined);
  assert.equal(s.said.at(-1), "no");
});

test("another job opened meanwhile is left alone", async () => {
  const other = job({ id: 99 });
  const s = sheet(job(), { reload: { cancelled_at: CANCELLED_AT }, switchTo: other });
  await s.page.cancelJob();
  assert.equal(other.cancelled_at, undefined);
  assert.equal(s.els.jobCancelBox, undefined);
});
