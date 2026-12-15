// A job's date is kept as its midnight. Three critical alerts (materials not
// here, nobody booked, 811 never called) asked for a date later than NOW, so
// each one went quiet at midnight and was missing on the morning the truck
// left. And "seven days" counted as 168 hours is a day too long or an hour too
// short in the week the clocks change.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/dashboard.html", "utf8");
const d = (s) => new Date(s);

function between(from, to) {
  const a = src.indexOf(from);
  assert.ok(a >= 0, "not found: " + from);
  const b = src.indexOf(to, a);
  assert.ok(b > a, "not found after it: " + to);
  return src.slice(a, b);
}

// The page's own lines: the two ends of the week, then each rule's filter.
const WEEK = between("const dayStart=new Date()", "const soon=");
const rule = (key) => between(`if (alertOn('${key}')) jobs.filter(`, "\n    .forEach(").replace(/^if \(alertOn\('\w+'\)\) /, "return ") + ";";

function alerts(key, jobs, now) {
  const Clock = class extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  };
  return new Function("jobs", "d", "Date", "nowMs", "jobHasCrew", "jobAssignments", "workerBySync", WEEK + rule(key))(
    jobs, (s) => new Clock(s), Clock, now, () => false, [], () => null).map((j) => j.id);
}

const job = (id, date, extra = {}) => ({ id, scheduled_date: date.toISOString(), status: "ACCEPTED", ...extra });
const RULES = ["materials_missing", "unassigned_scheduled", "locate_never_requested"];

test("a job today still has its alerts, in the morning and in the afternoon", () => {
  for (const key of RULES) for (const hour of [0, 7, 15, 23]) {
    const now = new Date(2026, 11, 15, hour, 30).getTime();
    assert.deepEqual(alerts(key, [job("today", new Date(2026, 11, 15)), job("tomorrow", new Date(2026, 11, 16))], now),
      ["today", "tomorrow"], `${key} at ${hour}:30`);
  }
});

test("yesterday's job and a finished or declined one have none", () => {
  const now = new Date(2026, 11, 15, 7).getTime(), today = new Date(2026, 11, 15);
  for (const key of RULES) assert.deepEqual(alerts(key, [
    job("yesterday", new Date(2026, 11, 14)),
    job("finished", today, { status: "COMPLETED" }),
    job("declined", today, { status: "DECLINED" }),
  ], now), [], key);
});

test("the two that look a week ahead still do, and no further", () => {
  const now = new Date(2026, 11, 15, 9).getTime();
  for (const key of ["materials_missing", "locate_never_requested"])
    assert.deepEqual(alerts(key, [job("in a week", new Date(2026, 11, 22)), job("later", new Date(2026, 11, 23))], now),
      ["in a week"], key);
});

test("the week on the home page ends after seven days, also when the clocks change", () => {
  // 14 March 2027 has 23 hours, 1 November 2026 has 25.
  for (const [y, m, day] of [[2027, 2, 10], [2026, 9, 28], [2026, 11, 15]]) {
    const Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [y, m, day, 9])); } };
    assert.equal(+new Function("Date", WEEK + "return in7;")(Clock), +new Date(y, m, day + 7));
  }
});

test("Today and This week in the jobs table are days, not hours", () => {
  const body = between("function jobMatchesView(j){", "\nfunction jobsMatching(");
  const see = (view, now, date) => {
    const Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } };
    return new Function("jobView", "d", "Date", body + "\nreturn jobMatchesView;")({ view }, d, Clock)(job("x", date));
  };
  const short = new Date(2027, 2, 14, 9).getTime();
  assert.equal(see("TODAY", short, new Date(2027, 2, 14)), true);
  assert.equal(see("TODAY", short, new Date(2027, 2, 15)), false, "tomorrow is not today on the 23-hour day");
  assert.equal(see("WEEK", short, new Date(2027, 2, 20)), true);
  assert.equal(see("WEEK", short, new Date(2027, 2, 21)), false);
});

test("the number on each chip is counted the same way as its list", () => {
  const Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [2027, 2, 14, 9])); } };
  const jobs = [13, 14, 15, 20, 21].map((n) => job(n, new Date(2027, 2, n)));
  jobs.push(job("cancelled", new Date(2027, 2, 14), { cancelled_at: "2027-03-01T00:00:00Z" }), { id: "no date", status: "ACCEPTED" });
  const counts = new Function("jobs", "d", "Date", between("const vcount = ", "const vchip = ") + "return viewCounts;")(jobs, d, Clock);
  assert.deepEqual([counts.TODAY, counts.WEEK, counts.UNSCHEDULED], [1, 3, 1]);
});
