// a770: the weekly timesheet lists a week's days in the order they happened,
// in every language.
//
// The days of a week were sorted by parsing their own LABEL back into a date:
// `new Date(d.toLocaleDateString(locale))`. That works for "11/9/2026" and for
// nothing else. In Spanish and French the label is day-first ("13/11/2026"):
// a day after the 12th does not parse at all, a day up to the 12th parses as
// another month, and the week came out shuffled, in a table whose whole
// purpose is to let somebody spot the shift that looks wrong (inventory
// 27 Dec, "new, small, display"; live by main's code).
//
// The real renderTimesheet out of dashboard.html (a670's harness). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { punchFlags, punchFlagHtml } from "../website/js/lib/clock-place.mjs";

const NAMES = ["perFootByWeek", "weekStart", "isPerFootShift", "shiftWhoName", "paidHoursOf",
  "hoursOf", "breakHoursOf", "breakRecorded", "renderTimesheet"];
const OT = { ok: true, otAfter: 40, otMult: 1.5 };

/** The Daily hours cell of each row: its day labels, top to bottom. */
function dayLabels(locale, times) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "" });
  const scope = {
    $, employees: [{ sync_id: "a", name: "Ana", pay_type: "HOURLY", hourly_rate: 20 }], times, jobs: [], runs: [], perFootCredits,
    tr: (k, ...a) => [k, ...a].join("|"), esc: String,
    shiftNeedsAWorker: (t) => !t.employee_sync_id, renderOtReadNote() {}, timesInWholeWeeks: () => times,
    dateLocale: () => locale, fmtHrs: (n) => Number(n).toFixed(2), fmtFeet: (n) => n + " ft",
    punchFlags, punchFlagHtml, jobBySync: () => null, clockPlaceRadiusFt: 500,
  };
  const code = [grabConstLine("d"), ...NAMES.map((n) => grab(n)), "return { renderTimesheet };"].join("\n");
  new Function(...Object.keys(scope), code)(...Object.values(scope)).renderTimesheet(OT);
  return els.timesheetRows.innerHTML.split("</tr>").slice(0, -1).map((row) => {
    const cell = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)][3][1];
    return [...cell.matchAll(/<div>([^:<]+): /g)].map((m) => m[1]);
  });
}

const shift = (y, m, day, hour = 7, hours = 8) => ({ employee_sync_id: "a", hourly_rate: 20, break_minutes: null, job_sync_id: null,
  started_at: new Date(y, m - 1, day, hour).toISOString(), ended_at: new Date(y, m - 1, day, hour + hours).toISOString() });
const label = (locale, y, m, day) => new Date(y, m - 1, day, 7).toLocaleDateString(locale);

// Monday to Saturday, 9-14 November 2026, as the Time tab holds them: newest first.
const WEEK = [14, 13, 12, 11, 10, 9].map((day) => shift(2026, 11, day));

for (const locale of ["en-US", "es-ES", "es-MX", "fr-FR", "fr-CA", "en-GB"]) {
  test(`${locale}: Monday to Saturday come out Monday to Saturday`, () => {
    const rows = dayLabels(locale, WEEK);
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], [9, 10, 11, 12, 13, 14].map((day) => label(locale, 2026, 11, day)));
  });
}

test("a week that runs over the end of a month and of a year stays in order (es)", () => {
  // Sunday 27 Dec 2026 to Saturday 2 Jan 2027, loaded in no order at all.
  const days = [[2027, 1, 2], [2026, 12, 28], [2027, 1, 1], [2026, 12, 31], [2026, 12, 27], [2026, 12, 30]];
  const rows = dayLabels("es-ES", days.map(([y, m, dd]) => shift(y, m, dd)));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], [[2026, 12, 27], [2026, 12, 28], [2026, 12, 30], [2026, 12, 31], [2027, 1, 1], [2027, 1, 2]]
    .map(([y, m, dd]) => label("es-ES", y, m, dd)));
});

test("two shifts on one day are still one line, placed by the earlier of them", () => {
  const rows = dayLabels("fr-FR", [shift(2026, 11, 13, 13, 4), shift(2026, 11, 12, 7, 8), shift(2026, 11, 13, 7, 4), shift(2026, 11, 10, 7, 8)]);
  assert.deepEqual(rows[0], [10, 12, 13].map((day) => label("fr-FR", 2026, 11, day)));
});

test("the page no longer reads a date back out of its own label", () => {
  const body = grab("renderTimesheet");
  assert.ok(!/new Date\(a\[0\]\)/.test(body), "a day's label is for people; it is not a date in es or fr");
});
