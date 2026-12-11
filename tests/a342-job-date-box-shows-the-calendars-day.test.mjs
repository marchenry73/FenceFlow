// a342 -- THE JOB SHEET'S AND THE WIZARD'S DATE BOX SHOW THE SAME DAY AS THE
// CALENDAR, AND SAVE DOESN'T MOVE A JOB.
//
//   node --test tests/a342-job-date-box-shows-the-calendars-day.test.mjs
//
// WHY THIS EXISTS. The calendar, the job lists and every alert put a job on the
// day its scheduled_date falls on in the office's own time zone (d(s), local).
// The job sheet's #j_scheduled_date and the wizard's #wz_sched_date used
// new Date(s).toISOString().slice(0,10) -- the UTC day. Whenever the stored
// moment sits across UTC midnight from local time, the two disagree: a job a
// phone stored at 7pm in New York (00:00Z next day), or the usual 08:00 east of
// UTC+8. saveJob always writes the box back as 08:00 local, so opening the
// sheet and pressing Save moved the job a day. A malformed stored value made
// toISOString() throw, which stopped the sheet from opening.
//
// WHAT IT CHECKS.
//   1. localDayInput gives the local day for moments late and early in the day,
//      in Tokyo too, and '' for blank or junk (positive control: the old
//      expression gets Tokyo wrong).
//   2. The box's value, saved the way saveJob / wizSaveSchedule save it, lands
//      on the same local day; an 08:00 job comes back exactly as stored.
//   3. Both date boxes use it, nothing reads scheduled_date as a UTC day, and
//      the save paths (now scheduledDatePatch, a343) and the calendar's day
//      cells read local days.

// Set before any Date is made so the Tokyo case is real where the platform
// honours a runtime TZ; the Tokyo assertions are skipped where it doesn't.
process.env.TZ = "Asia/Tokyo";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const head = "function localDayInput(s){";
const at = html.indexOf(head);
assert.ok(at >= 0, `missing: ${head}`);
const helperSrc = html.slice(at, html.indexOf("\n}\n", at)) + "\n}";
const localDayInput = new Function(helperSrc + "\nreturn localDayInput;")();
const inTokyo = new Date(2026, 11, 14).getTimezoneOffset() === -540;
// How saveJob and wizSaveSchedule turn the box back into a stored value.
const saveAs = (dt) => (dt ? new Date(dt + "T08:00:00").toISOString() : null);

test("localDayInput is the local day, and blank for nothing or junk", () => {
  for (const [h, m] of [[0, 5], [8, 0], [19, 0], [23, 59]]) {
    const stored = new Date(2026, 11, 14, h, m).toISOString();
    assert.equal(localDayInput(stored), "2026-12-14", `${h}:${m} local`);
  }
  assert.equal(localDayInput(new Date(2027, 0, 3, 8).toISOString()), "2027-01-03", "month and day are zero-padded");
  for (const v of [null, undefined, "", "not a date", "2026-13-45T99:00:00Z"]) assert.equal(localDayInput(v), "", String(v));
});

test("in Tokyo, a job saved for 08:00 on the 14th reads as the 14th", { skip: !inTokyo && "runtime TZ not honoured here" }, () => {
  const stored = "2026-12-13T23:00:00.000Z"; // 08:00 on 14 Dec in Tokyo
  // POSITIVE CONTROL: the old expression put it on the 13th.
  assert.equal(new Date(stored).toISOString().slice(0, 10), "2026-12-13");
  assert.equal(localDayInput(stored), "2026-12-14");
  assert.equal(saveAs(localDayInput(stored)), stored, "Save writes back exactly what was stored");
});

test("opening a job and pressing Save keeps it on its day", () => {
  const sameDay = (iso) => {
    const x = new Date(iso);
    return [x.getFullYear(), x.getMonth(), x.getDate()].join("-");
  };
  for (const h of [0, 7, 8, 12, 19, 23]) {
    const stored = new Date(2026, 5, 30, h, 30).toISOString();
    const resaved = saveAs(localDayInput(stored));
    assert.equal(sameDay(resaved), sameDay(stored), `a job at ${h}:30 moved`);
  }
  const eight = new Date(2026, 5, 30, 8, 0).toISOString();
  assert.equal(saveAs(localDayInput(eight)), eight, "an 08:00 job is written back unchanged");
  assert.equal(saveAs(localDayInput(null)), null, "an unscheduled job stays unscheduled");
});

test("both date boxes read the local day; the saves and the calendar are unchanged", () => {
  assert.match(html, /\$\('j_scheduled_date'\)\.value=localDayInput\(openJob\.scheduled_date\);/);
  assert.match(html, /const dateVal = localDayInput\(j\.scheduled_date\);/);
  assert.doesNotMatch(html, /scheduled_date\)\.toISOString\(\)/, "a date box still reads the UTC day");
  // Since a343 both saves go through scheduledDatePatch (an unchanged day is
  // not written at all; a343 tests that). They must not go back to the UTC day.
  assert.equal((html.match(/scheduledDatePatch\((dateEl\.value, openJob|\$\('wz_sched_date'\)\.value, wiz\.job)\.scheduled_date\)/g) || []).length, 2, "saveJob and wizSaveSchedule");
  assert.match(html, /const isoDate=cur\.getFullYear\(\)\+'-'\+pad2\(cur\.getMonth\(\)\+1\)\+'-'\+pad2\(cur\.getDate\(\)\);/,
    "the calendar's day cells are local days");
});
