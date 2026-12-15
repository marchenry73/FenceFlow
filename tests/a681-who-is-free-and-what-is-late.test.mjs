// Two answers the office plans by.
// "Free all week" looked only at the lead of a job, so somebody booked as extra
// crew was offered as free. And "running past its end" counted the Sundays the
// calendar skips, so a job was called late while its crew was on site.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/dashboard.html", "utf8");
const fn = (name) => {
  const at = src.indexOf("function " + name + "("), end = src.indexOf("\n}", at);
  assert.ok(at > 0 && end > at, name);
  return src.slice(at, end + 2);
};
const clock = (now) => class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } };

/** The names the page's own table calls free, on Tuesday 15 December 2026. */
function free(jobs, jobAssignments) {
  const els = { crewFreeRows: {}, crewFreeEmpty: { style: {} } };
  const now = new Date(2026, 11, 15, 9).getTime(), Clock = clock(now);
  new Function("$", "employees", "jobs", "jobAssignments", "d", "Date", "esc", "tr", "dateLocale",
    [fn("jobSiteDays"), fn("openAssignmentsFor"), fn("renderCrewAvailability"), "renderCrewAvailability();"].join("\n"))(
    (id) => els[id], [{ name: "Lee", sync_id: "E1" }, { name: "Sam", sync_id: "E2" }], jobs, jobAssignments,
    (s) => new Clock(s), Clock, String, (k) => k, () => "en-US");
  return els.crewFreeRows.innerHTML.split("</tr>").filter((r) => r.includes("crewFreeAllWeek")).map((r) => /<td>(\w+)/.exec(r)[1]);
}
const job = (o = {}) => ({ sync_id: "J1", status: "ACCEPTED", customer_name: "Pat", assigned_employee_sync_id: "E1",
  scheduled_date: new Date(2026, 11, 17).toISOString(), estimated_duration_hours: 8, ...o });
const row = (o = {}) => ({ job_sync_id: "J1", employee_sync_id: "E2", kind: "CREW", ended_at: null, ...o });

test("extra crew on a job this week are not free", () => {
  assert.deepEqual(free([job()], []), ["Sam"], "control: only the lead is on it");
  assert.deepEqual(free([job()], [row()]), []);
});

test("somebody taken off the job, or only allowed to see it, is free", () => {
  assert.deepEqual(free([job()], [row({ ended_at: "2026-12-10T00:00:00Z" })]), ["Sam"]);
  assert.deepEqual(free([job()], [row({ kind: "ACCESS" })]), ["Sam"]);
});

test("a cancelled, declined or later job takes nobody's week", () => {
  for (const o of [{ cancelled_at: "2026-12-10T00:00:00Z" }, { status: "DECLINED" }, { scheduled_date: new Date(2026, 11, 22).toISOString() }])
    assert.deepEqual(free([job(o)], [row()]), ["Lee", "Sam"], JSON.stringify(o));
});

/** How many days late the page's own rule calls a job, or null. */
function late(start, hours, now) {
  const at = src.indexOf("if (alertOn('job_overrun'))"), end = src.indexOf("\n    });", at);
  const Clock = clock(now.getTime()), dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const items = [];
  new Function("alertOn", "jobs", "d", "Date", "dayStart", "nowMs", "items", "tr", "name", fn("jobSiteDays") + "\n" + src.slice(at, end + 8))(
    () => true, [{ id: 1, status: "ACCEPTED", production_stage: "INSTALL", scheduled_date: start.toISOString(), estimated_duration_hours: hours }],
    (s) => new Clock(s), Clock, dayStart, now.getTime(), items, (_k, days) => days, () => "");
  return items.length ? items[0].text : null;
}

test("a job is late only after its last day on the calendar", () => {
  const saturday = new Date(2026, 11, 12); // two days' work: Saturday and Monday
  assert.equal(late(saturday, 16, new Date(2026, 11, 14, 10)), null, "Monday, the crew is there");
  assert.equal(late(saturday, 16, new Date(2026, 11, 15, 8)), 1, "Tuesday, and never '0 days'");
  assert.equal(late(saturday, 16, new Date(2026, 11, 18, 8)), 4);
});

test("a long job is not called late at the fifteen days the calendar draws", () => {
  const start = new Date(2026, 10, 2); // 160 hours, twenty site days: until 24 November
  assert.equal(late(start, 160, new Date(2026, 10, 24, 10)), null);
  assert.equal(late(start, 160, new Date(2026, 10, 25, 10)), 1);
});

test("a one-day job is late the next day, also across the 23-hour day", () => {
  assert.equal(late(new Date(2027, 2, 13), 8, new Date(2027, 2, 13, 23)), null);
  assert.equal(late(new Date(2027, 2, 13), 8, new Date(2027, 2, 14, 8)), 1);
  assert.equal(late(new Date(2027, 2, 13), 8, new Date(2027, 2, 15, 8)), 2);
});
