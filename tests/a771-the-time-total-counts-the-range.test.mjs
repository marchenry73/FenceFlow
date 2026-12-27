// a771: the Time tab's total counts per-foot pay for the range in view only.
//
// The line under the shift list says "N hours, $X" for what the filters show.
// The hours and the hourly cost followed the filters; the per-foot pay did
// not: every per-foot credit the company ever earned was added, whatever the
// range, person or job picked. "This week: 16.0 hours, $9,840" for a crew
// member who worked two days (inventory 27 Dec, "new, small, display"; live).
//
// The rule is lifted out of dashboard.html and run. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab } from "./a27-pricelist-lib.mjs";

const { perFootPayInView } = new Function(`${grab("perFootPayInView")}\nreturn { perFootPayInView };`)();

const day = (n) => new Date(2026, 11, n, 12).getTime();               // December 2026, local noon
const credit = (who, job, n, pay) => ({ who, jobSyncId: job, pay, finishedAt: n == null ? null : new Date(day(n)).toISOString() });
const CREDITS = [credit("Ana", "J1", 2, 400), credit("Ana", "J2", 22, 300), credit("Bo", "J2", 22, 300), credit("Bo", "J3", 23, 250),
  credit("Ana", "J4", null, 999)];
const WEEK = { from: new Date(2026, 11, 20).getTime(), to: new Date(2026, 11, 27).getTime() };   // Sun 20 - Sat 26 Dec
const ALL = { from: null, to: null };
const NOBODY = { who: "", job: "" };

test("a week in view counts that week's credits, not every credit there ever was", () => {
  assert.equal(perFootPayInView(CREDITS, NOBODY, WEEK), 850);
});

test("'All time' still counts them all, the undated one too", () => {
  assert.equal(perFootPayInView(CREDITS, NOBODY, ALL), 2249);
});

test("one person picked, or one job picked, counts only theirs", () => {
  assert.equal(perFootPayInView(CREDITS, { who: "Ana", job: "" }, WEEK), 300);
  assert.equal(perFootPayInView(CREDITS, { who: "", job: "J2" }, WEEK), 600);
  assert.equal(perFootPayInView(CREDITS, { who: "Bo", job: "J2" }, ALL), 300);
  assert.equal(perFootPayInView(CREDITS, { who: "Cy", job: "" }, ALL), 0);
});

test("the range's edges: its first moment is in, its last is out; a credit with no date is in no dated range", () => {
  const edge = (ms) => [{ who: "Ana", jobSyncId: "J", pay: 1, finishedAt: new Date(ms).toISOString() }];
  assert.equal(perFootPayInView(edge(WEEK.from), NOBODY, WEEK), 1);
  assert.equal(perFootPayInView(edge(WEEK.to - 1), NOBODY, WEEK), 1);
  assert.equal(perFootPayInView(edge(WEEK.to), NOBODY, WEEK), 0);
  assert.equal(perFootPayInView(edge(WEEK.from - 1), NOBODY, WEEK), 0);
  assert.equal(perFootPayInView([credit("Ana", "J", null, 5)], NOBODY, WEEK), 0);
  assert.equal(perFootPayInView(null, NOBODY, WEEK), 0);
});

test("the Time tab's total asks it, with the filters and the range on screen", () => {
  const body = grab("renderTime");
  assert.ok(body.includes("perFootPayInView(perFootCredits(jobs, times, employees, runs), timeFilter, timeRangeBounds())"),
    "renderTime does not hand the total the range in view");
  assert.ok(!/perFootCredits\(jobs, times, employees, runs\)\.reduce\(\(s,c\)=>s\+c\.pay,0\)/.test(body),
    "every credit ever earned is still added to the total");
});
