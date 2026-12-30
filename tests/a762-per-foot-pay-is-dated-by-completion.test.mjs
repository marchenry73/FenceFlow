// A762 -- a per-foot credit is paid in the week the job was completed.
//
// It was dated by the worker's last shift on the job, else by the job's
// updated_at. A job marked done in the week after its last shift put the
// credit into a week whose payroll file had already gone out (paid in no
// file); a job nobody clocked on moved to a new week with every later edit
// (paid in two files). Now: completed_at (r47's trigger writes it once).
// Work or completion before the cutover keeps the old date, so a credit
// already paid from the old week is not paid again; the phone
// (PayrollFile.footEarnedAt, PayrollFileTest) holds the same date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perFootCredits } from "../website/js/lib/pay.mjs";

const SRC = readFileSync(new URL("../website/js/lib/pay.mjs", import.meta.url), "utf8");
const emp = { sync_id: "fay", name: "Fay", pay_type: "PER_FOOT", per_foot_rate: 8 };
const runs = [{ job_sync_id: "j", manual_linear_feet: 100 }];
const shift = (ended) => ({ employee_sync_id: "fay", job_sync_id: "j", started_at: ended, ended_at: ended });
const job = (over) => ({ sync_id: "j", status: "COMPLETED", ...over });
const one = (jobs, shifts) => {
  const c = perFootCredits(jobs, shifts, [emp], runs);
  assert.equal(c.length, 1);
  assert.equal(c[0].pay, 800);
  return c[0].finishedAt;
};

test("a job completed the week after its last shift is dated by its completion", () => {
  const at = one([job({ completed_at: "2027-01-19T15:00:00+00:00", updated_at: "2027-01-19T15:00:00+00:00" })],
    [shift("2027-01-14T23:00:00Z")]);
  assert.equal(at, "2027-01-19T15:00:00+00:00");
});

test("a job nobody clocked on stays in its completion week however often it is edited", () => {
  const at = one([job({ assigned_employee_sync_id: "fay", completed_at: "2027-01-12T10:00:00Z", updated_at: "2027-02-20T10:00:00Z" })], []);
  assert.equal(at, "2027-01-12T10:00:00Z");
});

test("work or completion before the cutover keeps the date it was already paid by", () => {
  // Last shift in December, completed in January: the December week may already be paid.
  assert.equal(one([job({ completed_at: "2027-01-12T10:00:00Z" })], [shift("2026-12-29T23:00:00Z")]), "2026-12-29T23:00:00Z");
  // Completed before the cutover: the old rule.
  assert.equal(one([job({ completed_at: "2026-12-20T10:00:00Z" })], [shift("2026-12-15T23:00:00Z")]), "2026-12-15T23:00:00Z");
  // Nobody clocked on it: the old date was updated_at, which is no week to keep
  // (this line expected "2027-02-01", the edit, until a807: that IS the credit
  // moving into a second file). The completion dates it, before the cutover too.
  assert.equal(one([job({ assigned_employee_sync_id: "fay", completed_at: "2026-12-20T10:00:00Z", updated_at: "2027-02-01T00:00:00Z" })], []),
    "2026-12-20T10:00:00Z");
});

test("a job with no completed_at (finished before r47) keeps the old rule", () => {
  assert.equal(one([job({ updated_at: "2027-03-01T00:00:00Z" })], [shift("2027-02-10T23:00:00Z")]), "2027-02-10T23:00:00Z");
  assert.equal(one([job({ assigned_employee_sync_id: "fay", updated_at: "2027-03-01T00:00:00Z" })], []), "2027-03-01T00:00:00Z");
});

test("the cutover is one Sunday, the same in both copies", () => {
  const since = SRC.match(/PAY_BY_COMPLETION_SINCE = '([^']+)'/)[1];
  assert.equal(new Date(since).getUTCDay(), 0, "a Sunday, the start of a pay week");
  const kt = readFileSync(new URL("../app/src/main/java/com/fenceestimator/app/estimate/PayrollFile.kt", import.meta.url), "utf8");
  assert.match(kt, new RegExp(`PAY_BY_COMPLETION_SINCE: Long = java\\.time\\.Instant\\.parse\\("${since}"\\)`));
});

test("canary: the old rule dates the late-completed job by its last shift", () => {
  const before = SRC.replace(/finishedAt: earnedAt\(j\.completed_at, (ends\.length \? ends\[ends\.length - 1\] : null), j\.updated_at\)/,
    "finishedAt: $1 || j.updated_at || null");
  assert.notEqual(before, SRC, "the dating line is where this test expects it");
  const old = new Function(before.replace(/^export /gm, "") + "\nreturn perFootCredits;")();
  const c = old([job({ completed_at: "2027-01-19T15:00:00Z" })], [shift("2027-01-14T23:00:00Z")], [emp], runs);
  assert.equal(c[0].finishedAt, "2027-01-14T23:00:00Z");
});
