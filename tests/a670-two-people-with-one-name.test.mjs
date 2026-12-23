// TWO PEOPLE WITH THE SAME NAME ARE PAID AS TWO PEOPLE.
//
// The Pay tab, payroll.csv and the timesheet added shifts up by the person's
// NAME. Two Mikes at 30 hours each became one Mike at 60, with 20 hours of
// overtime nobody worked; and an hourly Mike beside a per-foot Mike lost all
// hourly pay, because one per-foot shift turned the whole line per-foot.
//
//   node --test tests/a670-two-people-with-one-name.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { punchFlags, punchFlagHtml } from "../website/js/lib/clock-place.mjs";

const NAMES = ["payWeekRows", "perFootByWeek", "weekStart", "isPerFootShift", "shiftWhoName", "paidHoursOf",
  "hoursOf", "breakHoursOf", "breakRecorded", "renderTimesheet"];
const OT = { ok: true, otAfter: 40, otMult: 1.5 };
const at = (day, hour) => new Date(2026, 10, 8 + day, hour).toISOString(); // Sunday 8 Nov 2026

function page(employees, times, jobs = [], runs = []) {
  const els = {};
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "" });
  const scope = {
    $, employees, times, jobs, runs, perFootCredits, tr: (k, ...a) => [k, ...a].join("|"), esc: String,
    shiftNeedsAWorker: (t) => !t.employee_sync_id, renderOtReadNote() {}, timesInWholeWeeks: () => times,
    dateLocale: () => "en-US", fmtHrs: (n) => Number(n).toFixed(2), fmtFeet: (n) => n + " ft",
    // The day line's clock-place note (a734): the page's own imports; these
    // shifts carry no place, so it adds nothing.
    punchFlags, punchFlagHtml, jobBySync: () => null, clockPlaceRadiusFt: 500,
  };
  const code = [grabConstLine("d"), ...NAMES.map((n) => grab(n)), `return { ${NAMES.join(", ")} };`].join("\n");
  const api = new Function(...Object.keys(scope), code)(...Object.values(scope));
  return {
    pay: () => api.payWeekRows(times, api.perFootByWeek(perFootCredits(jobs, times, employees, runs)), OT),
    sheet: () => {
      api.renderTimesheet(OT);
      return els.timesheetRows.innerHTML.split("</tr>").slice(0, -1)
        .map((r) => [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<div[\s\S]*/, "")));
    },
  };
}
const shift = (who, day, hours, rate, job = null) => ({ employee_sync_id: who, hourly_rate: rate, break_minutes: null,
  started_at: at(day, 6), ended_at: at(day, 6 + hours), approved_at: at(9, 9), job_sync_id: job });
const hourly = (id) => ({ sync_id: id, name: "Mike", pay_type: "HOURLY", hourly_rate: 20 });
const perFoot = { sync_id: "pf", name: "Mike", pay_type: "PER_FOOT", per_foot_rate: 8, hourly_rate: 0 };
const JOB = { sync_id: "J", status: "COMPLETED", calibration_pixels_per_foot: 20 };
const RUNS = [{ job_sync_id: "J", manual_linear_feet: 100 }];

test("two hourly people called Mike: two lines, no overtime", () => {
  const p = page([hourly("a"), hourly("b")], [1, 2, 3].flatMap((n) => [shift("a", n, 10, 20), shift("b", n, 10, 20)]));
  assert.deepEqual(p.pay().map((r) => [r.who, r.hours, r.ot, r.gross]), [["Mike", 30, 0, 600], ["Mike", 30, 0, 600]]);
  // Regular, overtime and total on the timesheet.
  assert.deepEqual(p.sheet().map((c) => c.slice(4, 7)), [["30.00", "—", "30.00"], ["30.00", "—", "30.00"]]);
});

test("an hourly Mike beside a per-foot Mike keeps their hourly pay, and only one is credited the fence", () => {
  const p = page([hourly("a"), perFoot], [shift("a", 1, 10, 20), shift("pf", 1, 10, 0, "J")], [JOB], RUNS);
  assert.deepEqual(p.pay().map((r) => [!!r.perFoot, r.rate, r.gross]).sort(), [[false, 20, 200], [true, 8, 800]]);
  assert.deepEqual(p.sheet().map((c) => c[7]).sort(), ["timesheetFeetCell|100 ft|1", "—"].sort());
});

test("a per-foot person with no finished job still shows their own rate", () => {
  const p = page([{ ...perFoot, sync_id: "other", per_foot_rate: 3 }, perFoot], [shift("pf", 1, 10, 0)]);
  assert.deepEqual(p.pay().map((r) => [r.rate, r.gross]), [[8, 0]]);
});

test("Reports: the crew table and crew-report.csv keep two Mikes on two lines", () => {
  const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
  const at = page.indexOf("  // Hours by crew\n");
  const block = page.slice(at, page.indexOf("  // Everything per-person", at));
  assert.ok(at > 0 && block.includes("byEmp"), "the block this test runs has moved");
  const group = (key, hours) => ({ key, emp: key === "__none__" ? null : { sync_id: key }, name: key === "__none__" ? "" : "Mike",
    hours, cost: hours * 20, jobs: new Set(["J"]) });
  const els = {};
  const scope = { tr: String, esc: String, money: (n) => "$" + n, fmtHrs: String, arAging: [], dateLocale: () => "en-US",
    $: (id) => (els[id] ??= {}), crewIndex: () => [group("a", 30), group("b", 12), group("__none__", 2)], timesIn: [] };
  const rows = new Function(...Object.keys(scope), `${grab("renderDetailTables")}\n${block}\nreturn renderDetailTables(byEmp, []).crew;`)(
    ...Object.values(scope));
  assert.deepEqual(rows.map(([n, v]) => [n, v.hours, v.cost]), [["Mike", 30, 600], ["Mike", 12, 240], ["jobBatchUnassigned", 2, 40]]);
  assert.equal(els.repCrew.innerHTML.match(/>Mike</g).length, 2);
});

test("one person's week is still one line, and shifts with nobody on them stay together", () => {
  const p = page([hourly("a")], [shift("a", 1, 25, 20), shift("a", 3, 25, 20), shift("", 1, 2, 20), shift(null, 2, 2, 20)]);
  assert.deepEqual(p.pay().map((r) => [r.who, r.hours, r.ot]).sort(), [["Mike", 50, 10], ["timeWhoNobody", 4, 0]]);
});
