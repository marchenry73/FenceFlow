// The Jobs list could not show who still owes money, which booked jobs have
// nobody on them, or what was cancelled. And its export had five columns: no
// phone, email, crew or price, with a cancelled job reading as plain ACCEPTED.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const at = (days) => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + days); return x.toISOString(); };
const CREW = [{ sync_id: "e1", name: "Ana" }, { sync_id: "e2", name: "Ben" }, { sync_id: "gone", name: "Cal", is_active: false }];
const BOOKED = [{ job_sync_id: "extra", employee_sync_id: "e2", kind: "CREW" }, { job_sync_id: "lead", employee_sync_id: "e2", kind: "CREW" }];
const job = (id, extra = {}) => ({ id, sync_id: id, status: "ACCEPTED", price: 1000, amount_paid: 0, ...extra });

function page(jobs, { view = "ALL", money = true } = {}) {
  const box = { innerHTML: "" };
  const P = load(["jobMatchesView", "jobOwedOf", "jobLacksCrew", "jobsMatching", "jobHasText", "renderJobStatusChips", "jobsCsv",
    "customerMoney", "owedAgainstOf", "cancelledKeptOf", "cancelledRefundDueOf", "stillOwed", "balanceOf", "netPaid",
    "jobHasCrew", "jobCrewList", "openAssignmentsFor"], {
    jobs, jobView: { q: "", status: "ALL", view }, jobAssignments: BOOKED, d: (s) => new Date(s),
    workerBySync: (s) => CREW.find((e) => e.sync_id === s) || null, contractTotalOf: (j) => j.price,
    canSeeMoney: () => money, tr: (k) => k, esc: String, $: () => box, jobStatusLabel: (s) => s,
  }, "const JOB_STATUS_ORDER = ['DRAFT','SENT','ACCEPTED','COMPLETED','DECLINED'];");
  return { P, box, ids: () => P.jobsMatching().map((j) => j.id) };
}
const on = (v) => v ? new Date(v).toLocaleDateString() : "";
const chipCount = (html, view) => Number((new RegExp(`data-view="${view}">[^<]*<span class="chip-n">(\\d+)<`).exec(html) || [])[1] || 0);

const OWED = [
  job("unpaid", { status: "COMPLETED" }), job("part", { amount_paid: 400 }), job("paid", { amount_paid: 1000 }),
  job("refunded", { amount_paid: 1000, refunded_amount: 1000 }),
  job("quote", { status: "SENT" }), job("declined", { status: "DECLINED" }),
  job("cancelled, kept 300", { cancelled_at: at(-3), cancellation_retained: 300, amount_paid: 100 }),
  job("cancelled, nothing kept", { cancelled_at: at(-3), cancellation_retained: 0 }),
  job("cancelled, not known", { cancelled_at: at(-3) }),
];
const CREWLESS = [
  job("today", { scheduled_date: at(0) }), job("later", { scheduled_date: at(40) }),
  job("left", { scheduled_date: at(2), assigned_employee_sync_id: "gone" }),
  job("yesterday", { scheduled_date: at(-1) }), job("no date"),
  job("lead", { scheduled_date: at(2), assigned_employee_sync_id: "e1" }), job("extra", { scheduled_date: at(2) }),
  job("finished", { status: "COMPLETED", scheduled_date: at(0) }), job("declined", { status: "DECLINED", scheduled_date: at(2) }),
  job("cancelled", { scheduled_date: at(2), cancelled_at: at(-1) }),
];

test("still owed: sold and not paid, and what was kept on a cancelled job", () => {
  assert.deepEqual(page(OWED, { view: "OWED" }).ids(), ["unpaid", "part", "refunded", "cancelled, kept 300"]);
});

test("no crew booked: from today on, with nobody who still works here", () => {
  assert.deepEqual(page(CREWLESS, { view: "NOCREW" }).ids(), ["today", "later", "left"]);
});

test("cancelled shows the cancelled ones, and only those", () => {
  assert.deepEqual(page(CREWLESS, { view: "CANCELLED" }).ids(), ["cancelled"]);
});

test("the number on a chip is the number of jobs behind it", () => {
  for (const list of [OWED, CREWLESS]) {
    const { P, box } = page(list);
    P.renderJobStatusChips();
    for (const view of ["OWED", "NOCREW", "CANCELLED"])
      assert.equal(chipCount(box.innerHTML, view), page(list, { view }).ids().length, view);
  }
});

test("no chip for an empty view, and none about money for a role that may not see it", () => {
  const none = page([job("paid", { amount_paid: 1000 })]);
  none.P.renderJobStatusChips();
  assert.doesNotMatch(none.box.innerHTML, /data-view="(OWED|NOCREW|CANCELLED)"/);
  const crew = page(OWED, { money: false });
  crew.P.renderJobStatusChips();
  assert.doesNotMatch(crew.box.innerHTML, /data-view="OWED"/);
  assert.match(crew.box.innerHTML, /data-view="CANCELLED"/);
});

const FULL = job("lead", { customer_name: "Kim", address: "1 Elm", phone: "555-010-4567", email: "kim@example.com", notes: "Gate left",
  amount_paid: 400, scheduled_date: at(2), created_at: at(-9), assigned_employee_sync_id: "e1" });

test("the export says who, when, what is owed and who is on it", () => {
  const [header, rows] = page([]).P.jobsCsv([FULL], on);
  const row = Object.fromEntries(header.map((h, i) => [h, rows[0][i]]));
  assert.deepEqual(row, { Customer: "Kim", Address: "1 Elm", Status: "ACCEPTED", Scheduled: on(at(2)), Paid: "400.00", Cancelled: "",
    Phone: "555-010-4567", Email: "kim@example.com", Crew: "Ana, Ben", Created: on(at(-9)), Price: "1000.00", "Still owed": "600.00", Notes: "Gate left" });
});

test("the first five columns stay where they were, and every row is as long as the header", () => {
  for (const money of [true, false]) {
    const [header, rows] = page([], { money }).P.jobsCsv([FULL, ...OWED], on);
    assert.deepEqual(header.slice(0, 5), ["Customer", "Address", "Status", "Scheduled", "Paid"]);
    assert.ok(rows.every((r) => r.length === header.length && !r.includes(undefined)));
    assert.equal(header.includes("Price"), money);
    assert.equal(header.includes("Still owed"), money);
  }
});

test("a cancelled job says so in the export", () => {
  const [header, rows] = page([]).P.jobsCsv([OWED[6]], on);
  assert.equal(rows[0][header.indexOf("Cancelled")], on(at(-3)));
  assert.equal(rows[0][header.indexOf("Still owed")], "200.00");
});

test("the button uses it, and the new words are there in three languages", () => {
  assert.match(src, /downloadCsv\('fenceflow-jobs\.csv',\s*\.\.\.jobsCsv\(picked, /);
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) for (const key of ["jobViewNoCrew", "custOwed", "jobCancelledBadge"]) assert.ok(TL[lang][key], lang + " " + key);
});
