// A191 -- MONEY THE OWNER IS OWED VANISHED FROM REPORTS BECAUSE OF A DATE FILTER.
//
// ReportsViewModel.recompute() narrows every job to the chosen window:
//
//     val jobs = allJobs.filter { jobDate(it) in fromMillis..toMillis }
//
// and that is right for almost everything on that screen. Quotes sent, jobs
// won, materials bought, the funnel, the lead sources, hours clocked -- those
// are EVENTS, and asking "how many in March" is the question the window is
// for.
//
// "Still owed" is not an event. It is a balance, and a balance has no date:
// either the customer owes you money right now or they do not. Built from the
// windowed list, a job accepted in January and still unpaid simply was not in
// the February report -- the card said "all paid", which is the worst possible
// way for that to be wrong (see the memory note "empty answer reads as good
// news": a figure that is absent reads as a figure that is zero).
//
// And it could be checked against another screen: JobsViewModel.outstandingTotal
// counts EVERY won job, no window at all. So the home screen and the reports
// screen gave two different answers to the same question, and nothing on
// either screen said why.
//
// This is a check on the SOURCE -- the figure is assembled inside a coroutine
// that reads a Room repository, which node cannot drive. Each assertion names
// the exact expression, so a revert reads as a failure rather than as a clean
// file. The window's OTHER readers are pinned too: the point is not "stop
// filtering", it is "outstanding is the one figure the window does not apply
// to", and a fix that quietly de-windowed the whole screen would be a
// different and worse bug.
//
// Run: node --test tests/a191-money-owed-is-not-in-a-window.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const REPORTS = read("app/src/main/java/com/fenceestimator/app/ui/reports/ReportsViewModel.kt");
const JOBS = read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobsViewModel.kt");
const MONEY = read("app/src/main/java/com/fenceestimator/app/estimate/JobMoney.kt");

/** Comments out. A comment describing where a figure comes from is not the figure. */
const code = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1 ");

const REPORTS_CODE = code(REPORTS);
const JOBS_CODE = code(JOBS);
const MONEY_CODE = code(MONEY);

/** The `outstanding = ...` assignment, up to the next named field of the builder. */
function outstandingBlock() {
  const at = REPORTS_CODE.indexOf("outstanding = ");
  assert.ok(at > 0, "the `outstanding` figure is gone from ReportsViewModel");
  const after = REPORTS_CODE.slice(at);
  const end = after.indexOf("payments = ");
  assert.ok(end > 0, "could not find the end of the outstanding block (`payments = ` moved)");
  return after.slice(0, end);
}

test("POSITIVE CONTROL: the window, the figure and the other screen are all found", () => {
  assert.match(REPORTS_CODE, /val allJobs = repository\.getAllJobs\(\)/,
    "the unfiltered job list is gone -- re-read this file");
  assert.match(REPORTS_CODE, /val jobs = allJobs\.filter \{ jobDate\(it\) in fromMillis\.\.toMillis \}/,
    "the date window is gone or was respelled -- re-read this file");
  assert.match(REPORTS_CODE, /outstanding = /, "the outstanding figure is gone");
  assert.match(JOBS_CODE, /val outstandingTotal: StateFlow<Double\?>/,
    "JobsViewModel.outstandingTotal is gone -- there is nothing left to agree with");
  assert.ok(REPORTS.length > 20000, `ReportsViewModel.kt read ${REPORTS.length} chars -- check the path`);
});

// -------------------------------------------------------------------------
// 1. THE FIGURE ITSELF
// -------------------------------------------------------------------------

test("outstanding is built from EVERY won job, not from the date-windowed list", () => {
  const block = outstandingBlock();
  assert.ok(block.length > 300, `the outstanding block read ${block.length} chars`);
  // The expression that shipped, named exactly, so a revert goes red.
  assert.ok(!/outstanding = jobs\.filter \{ it\.isWon \}/.test(block),
    "outstanding is back to `jobs.filter { it.isWon }` -- the date-windowed list, " +
    "so a job owing money outside the chosen window is silently absent and the card reads 'all paid'");
  assert.match(block, /outstanding = allJobs\.filter \{ it\.isWon \}/,
    "outstanding does not read the unfiltered allJobs");
  // And nothing inside the block reaches back into the windowed list for a
  // row it then prices -- that would re-introduce the window one level down.
  const body = block.slice(block.indexOf("{"));
  assert.ok(!/\bjobs\.filter\b/.test(body) && !/\bjobs\.firstOrNull\b/.test(body),
    "the outstanding block reads the windowed `jobs` list inside itself");
});

test("the reason outstanding is not a windowed figure is written down beside it", () => {
  // A bare `allJobs` here looks like a typo to the next person, and the next
  // person is the one who will "fix" it back. Anchored on words that are
  // claims, not turns of phrase, so this does not go red over wording.
  const at = REPORTS.indexOf("outstanding = allJobs");
  assert.ok(at > 0, "outstanding no longer reads allJobs -- see the test above");
  const doc = REPORTS.slice(Math.max(0, at - 2200), at);
  for (const must of ["window", "owed", "allJobs"]) {
    assert.ok(doc.includes(must),
      `the comment above outstanding no longer mentions "${must}" -- the reason it ignores ` +
      `the date window is being lost, and the next reader will put the filter back`);
  }
  // The agreement with the other screen is the testable half of the reason.
  assert.ok(doc.includes("outstandingTotal"),
    "the comment no longer names JobsViewModel.outstandingTotal, the figure this has to agree with");
});

test("the two screens compute the same balance the same way", () => {
  // Not just "both unfiltered": both have to price against the CONTRACT (what
  // the customer accepted, plus signed change orders) rather than the live
  // recompute, or they would still disagree -- that is the bug a142 and the
  // billableTotal funnel exist for.
  const block = outstandingBlock();
  // Priced by contractOf(), the one the profit statement uses as well.
  assert.match(block, /val contract = contractOf\(job\)/);
  const from = REPORTS_CODE.indexOf("fun contractOf(");
  assert.match(REPORTS_CODE.slice(from, from + 700), /JobMoney\.owedAgainst\(job, JobMoney\.billableTotal\(job, live, orders\)\)/,
    "Reports no longer prices the balance against the accepted contract");
  assert.match(block, /JobMoney\.netPaid\(job\)/,
    "Reports no longer nets off what has actually been paid");
  assert.match(JOBS_CODE, /JobMoney\.billableTotal\(/,
    "JobsViewModel no longer prices the balance against the accepted contract");
  // The home screen goes through JobMoney.stillOwed, which is the same
  // subtraction with the same floor -- asserted in JobMoney itself rather
  // than assumed, because "both are unfiltered" is worth nothing if the two
  // then subtract different things.
  assert.match(JOBS_CODE, /JobMoney\.stillOwed\(/,
    "JobsViewModel no longer nets off what has actually been paid");
  // There is now ONE flooring decision and both surfaces call it. That is a
  // stronger guarantee than what this used to pin, which was two separately
  // written copies of the same expression, asserted to be identical: they
  // agreed by coincidence, and would have gone on passing right up until one
  // of them moved -- which is the drift this whole file exists for, left
  // standing in the guard against it.
  //
  // So the three assertions below pin the funnel instead: owedFrom holds the
  // subtraction and the floor, stillOwed is that call, and OwedRow is that
  // call. A second copy of the arithmetic cannot now be reintroduced on
  // either screen without one of these failing, and the per-copy patterns are
  // gone because there are no longer two copies to compare.
  assert.match(MONEY_CODE, /fun owedFrom\(contractTotal: Double, netPaid: Double\): Double =\s*\n?\s*\(contractTotal - netPaid\)\.coerceAtLeast\(0\.0\)/,
    "JobMoney.owedFrom is no longer `contract - netPaid`, floored -- the single " +
    "definition both screens read has changed underneath them");
  assert.match(MONEY_CODE, /fun stillOwed\(job: Job, contractTotal: Double\): Double =\s*\n?\s*owedFrom\(contractTotal, netPaid\(job\)\)/,
    "JobMoney.stillOwed no longer goes through owedFrom, so the home screen has its " +
    "own subtraction again");
  assert.match(REPORTS_CODE, /val outstanding: Double get\(\) = JobMoney\.owedFrom\(contractTotal, paid\)/,
    "OwedRow.outstanding no longer goes through JobMoney.owedFrom, so Reports has its " +
    "own subtraction again -- exactly the drift this test exists to catch");
  // Both count exactly the won jobs. Neither may widen to all jobs -- a
  // declined quote with line items on it was never money anybody owed.
  assert.match(JOBS_CODE, /val won = allJobs\.filter \{ it\.isWon \}/,
    "JobsViewModel.outstandingTotal no longer counts only won jobs");
});

// -------------------------------------------------------------------------
// 2. THE WINDOW STILL APPLIES TO EVERYTHING IT SHOULD
// -------------------------------------------------------------------------

test("the period figures are still period figures", () => {
  // THE OTHER WAY TO GET THIS WRONG. "Outstanding ignores the window" is one
  // line; "the reports screen ignores the window" is a screen whose date
  // picker does nothing, and it would pass a test that only looked at
  // outstanding.
  const checks = [
    [/materialCost = jobs\.filter \{ it\.isWon \}\.sumOf/, "materials bought"],
    [/jobsWon = jobs\.count \{ it\.isWon \}/, "jobs won"],
    [/quotesSent = jobs\.count \{ it\.status != JobStatus\.DRAFT \}/, "quotes sent"],
    // The quote figures read the same window over the phone's jobs plus the
    // declined ones hidden in the trash (a693's phone half, DeclinedAwayTest).
    [/val quoteJobs = quoteHistory\.filter \{ jobDate\(it\) in fromMillis\.\.toMillis \}/, "the quote figures' list"],
    [/quotesSent = quotesSentOf\(quoteJobs\)/, "quotes sent, with the hidden declined quotes"],
    [/funnel = funnel\(quoteJobs\)/, "the funnel"],
    [/leadSources = leadSourceRows\(quoteJobs\)/, "lead sources"],
    [/lostReasons = lostReasonRows\(quoteJobs\)/, "why quotes were lost"],
    [/hoursByCrew = hoursByCrew\(jobs, times, employees\)/, "hours by crew"],
    [/crewDetail = crewDetail\(jobs, times, employees\)/, "crew detail"],
    [/fenceTypes = fenceTypes\(jobs\)/, "fence types"],
  ];
  for (const [re, what] of checks) {
    assert.match(REPORTS_CODE, re,
      `${what} no longer reads the date-windowed jobs list: the date picker has stopped ` +
      `meaning anything for it`);
  }
  // Money in is windowed by when it ARRIVED, from the ledger -- not by any job
  // timestamp. That is its own fix and must survive this one.
  assert.match(REPORTS_CODE, /repository\.getPaymentsBetween\(fromMillis, toMillis\)/,
    "collected money is no longer counted from the payment ledger by arrival date");
  assert.match(REPORTS_CODE, /collected = payments\.sumOf \{ it\.amount \}/,
    "collected no longer sums the ledger payments in the period");
});

test("the expense and time filters still hang off the windowed jobs", () => {
  // These narrow by jobId through the windowed set, so they are windowed
  // transitively. Pinned because widening `jobs` to `allJobs` here would make
  // labour cost and other expenses all-time figures sitting next to a
  // one-month revenue figure -- a profit line that reads as a loss.
  assert.match(REPORTS_CODE, /val jobIds = jobs\.map \{ it\.id \}\.toSet\(\)/,
    "the windowed job-id set is gone");
  assert.match(REPORTS_CODE, /getAllExpenses\(\)\.filter \{ it\.jobId in jobIds \}/,
    "expenses no longer narrow to the windowed jobs");
  assert.match(REPORTS_CODE, /filter \{ it\.jobId in jobIds && !it\.isRunning/,
    "time entries no longer narrow to the windowed jobs");
});

// -------------------------------------------------------------------------
// 3. TEETH
// -------------------------------------------------------------------------

test("CANARY: the shipped expression is detected", () => {
  // The exact text that was there, run past the same matcher. If this cannot
  // be spotted, the check above is decoration.
  const pretend = `
                outstanding = jobs.filter { it.isWon }.map { job ->
                    val runs = repository.getFenceRuns(job.id)
                }.filter { it.outstanding > 0.01 }.sortedByDescending { it.outstanding },
                payments = paymentsInPeriod,`;
  const at = pretend.indexOf("outstanding = ");
  const block = pretend.slice(at, pretend.indexOf("payments = "));
  assert.ok(/outstanding = jobs\.filter \{ it\.isWon \}/.test(block),
    "THE CANARY DID NOT FIRE: the windowed expression read as the unwindowed one");
  assert.ok(!/outstanding = allJobs\.filter \{ it\.isWon \}/.test(block),
    "THE CANARY DID NOT FIRE: the matcher for allJobs matched a block that has none");
});

test("CANARY: a fix that de-windowed the whole screen is detected", () => {
  const pretend = `
        materialCost = allJobs.filter { it.isWon }.sumOf { materials[it.id] ?: 0.0 },
        jobsWon = allJobs.count { it.isWon },`;
  assert.ok(!/materialCost = jobs\.filter \{ it\.isWon \}\.sumOf/.test(pretend),
    "THE CANARY DID NOT FIRE: an all-time materials figure read as a windowed one");
});
