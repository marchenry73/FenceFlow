// a603 -- A CANCELLED JOB IS NOT A SALE (owner, 12 December 2026).
//
// Cancelling leaves the status alone and stamps cancelled_at, so every figure
// that asked the status by itself went on counting the job as won, at its full
// price. Money really kept still has to show. Pure: no database, no network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("website/dashboard.html");
const grab = (name) => {
  const at = page.indexOf(`\nfunction ${name}(`) + 1;
  assert.ok(at > 0, name);
  return page.slice(at, page.indexOf("\n}", at) + 2).replace(/^(function \w+\([^)]*\)\{[^\n]*\})\n[\s\S]*$/, "$1");
};
const names = ["bizMs", "inWindow", "isWonJob", "wonAt", "quoteDeliveredAt", "outstandingFromLedger", "depositAskedOf",
  "bizHeadline", "pipelineFunnel", "cancelledKeptOf", "owedAgainstOf"];
const L = new Function("const contractTotalOf = j => Number(j.contract_total || 0);\n" + names.map(grab).join("\n") + `\nreturn {${names}};`)();

const AT = "2026-12-05T12:00:00Z", FROM = Date.parse("2026-12-01T00:00:00Z"), TO = Date.parse("2026-12-31T00:00:00Z");
const sold = { sync_id: "sold", status: "ACCEPTED", created_at: AT, quote_sent_at: AT, signed_at: AT, contract_total: 4000 };
const gone = { ...sold, sync_id: "gone", cancelled_at: "2026-12-10T12:00:00Z", cancellation_retained: 150 };
const ctx = { from: FROM, to: TO, runs: [], shifts: [], seeMoney: true, contractOf: (j) => j.contract_total, feetOf: () => 0,
  hoursOf: () => 0, payments: [{ job_sync_id: "gone", amount: 100, received_at: AT }] };

test("a cancelled job is in no count, value or win rate", () => {
  const h = L.bizHeadline([sold, gone], ctx);
  assert.deepEqual(h.won.map((j) => j.sync_id), ["sold"]);
  assert.equal(h.signedValue, 4000);
  assert.equal(L.isWonJob(gone), false);
  assert.equal(L.wonAt(gone), null);
  // Planted failure: asking the status alone counts it.
  assert.equal([sold, gone].filter((j) => j.status === "ACCEPTED").length, 2);
});

test("the money already paid on it still shows as collected", () => {
  assert.equal(L.bizHeadline([sold, gone], ctx).collected, 100);
});

test("what is owed on it is what was kept, not the contract", () => {
  const ledger = new Map([["gone", { paid: 100 }]]);
  assert.match(page, /outstandingFromLedger\(uni\.filter\(j => isWonJob\(j\) \|\| j\.cancelled_at\), owedAgainstOf, ledger\)/);
  const o = L.outstandingFromLedger([sold, gone], L.owedAgainstOf, ledger);
  assert.deepEqual(o.rows.map((r) => [r.job.sync_id, r.owed]), [["sold", 4000], ["gone", 50]]);
});

test("the lead funnel stops a cancelled job at the quote, even one paid in full", () => {
  const steps = L.pipelineFunnel([sold, { ...gone, final_sign_off_at: AT }], FROM, TO, { seeMoney: true, paidAt: new Map([["gone", AT]]) });
  const n = Object.fromEntries(steps.map((s) => [s.key, s.value]));
  assert.deepEqual([n.lead, n.delivered, n.won, n.installed, n.paid], [2, 2, 1, 0, 0]);
});

test("the dashboard's month and the briefing use the same rule", () => {
  assert.match(page, /const won=jobs\.filter\(j=>isWonJob\(j\)\n\s+&& d\(j\.scheduled_date\|\|j\.created_at\)>=m\)\.length;/);
  assert.match(page, /const wonJobs\s+= jobs\.filter\(j => !j\.cancelled_at && j\.quote_approved_at/);
});

test("the phone's reports, weekly note, late alert and money owed ask the job, not its status", () => {
  const app = "app/src/main/java/com/fenceestimator/app/";
  for (const f of ["ui/reports/ReportsViewModel.kt", "ui/jobs/JobsViewModel.kt", "notify/WeeklySummary.kt", "notify/OverdueWatcher.kt"]) {
    const kt = read(app + f);
    assert.doesNotMatch(kt, /status\.isWon/, f);
    assert.match(kt, /\b(it|job)\.isWon\b/, f);
  }
  assert.match(read(app + "data/Entities.kt"), /val Job\.isWon: Boolean\n\s+get\(\) = status\.isWon && cancelledAt == null/);
});
