// a750: the first open day is named beside a sold job with no date: on the
// calendar's "Sold, no date yet" chips and in the "approved, never scheduled"
// alert. a748 put the offer on the job sheet; the office still had to open
// each job to find it. Here the day is said where the undated jobs are listed,
// for the job as STORED (its lead, extra crew and estimate), and the sheet the
// chip or alert opens offers "Use this date" as before. Nothing is booked here.
//
// The page's own functions run in a vm; the alert's wiring is read. No
// network, no browser, no database.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as off from "../website/js/lib/crew-days-off.mjs";
import { bookedDays, firstOpenDay, OPEN_DAY_LOOK_AHEAD } from "../website/js/lib/first-open-day.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DASH = read("website/dashboard.html");
const fn = (name) => {
  const at = DASH.indexOf("function " + name + "("), end = DASH.indexOf("\n}", at);
  assert.ok(at > 0 && end > at, name);
  return DASH.slice(at, end + 2);
};
const tr = (k, ...a) => (a.length ? `[${k}:${a.join("|")}]` : `[${k}]`);
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ann = { sync_id: "E1", name: "Ann" }, bo = { sync_id: "E2", name: "Bo" };

// Today in the vm is Sun 27 Dec 2026, 15:00, so "from tomorrow" is Mon 28.
const NOW = new Date(2026, 11, 27, 15).getTime();
class FixedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const at = (iso, h = 8) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, h).toISOString(); };
const dayWord = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

function page({ perm = true, access = true, ready = false, daysOff = [], jobs = [], assignments = [], cancelAsked = () => false } = {}) {
  const els = {};
  const $ = (id) => (els[id] ||= { id, innerHTML: "", textContent: "", style: {}, querySelectorAll: () => [] });
  const people = { E1: ann, E2: bo };
  const ctx = {
    $, tr, esc, Date: FixedDate, dateLocale: () => "en-US", d: (x) => new Date(x),
    jobs, jobAssignments: assignments, employees: [ann, bo], crewRoster: [],
    crewAccessReady: access, crewDaysOffReady: ready, crewDaysOffKeys: off.offKeys(daysOff),
    hasPerm: (p) => perm && p === "SCHEDULE_AND_ASSIGN", workerBySync: (id) => people[id] || null,
    assignableWorkers: (e) => e.filter((p) => p.is_active !== false),
    localIso: off.localIso, bookedDays, firstOpenDay, OPEN_DAY_LOOK_AHEAD,
    showJob: () => {}, askedToCancel: cancelAsked,
  };
  vm.createContext(ctx);
  vm.runInContext([fn("openAssignmentsFor"), fn("localDayInput"), fn("daysOffDay"), fn("jobSidsOn"), fn("openDayBooked"),
    fn("openDayFor"), fn("openDayNames"), fn("storedOpenDay"), fn("storedOpenDayWords"), fn("renderUnscheduled")].join("\n"), ctx);
  return { ctx, els };
}
const sold = (o) => ({ id: o.sync_id, status: "ACCEPTED", customer_name: "C " + o.sync_id, scheduled_date: null,
  quote_approved_at: "2026-12-01T12:00:00Z", created_at: "2026-11-20T12:00:00Z", estimated_duration_hours: 8, ...o });

test("a stored job's first open day: its own lead, extra crew and estimate, around the other jobs", () => {
  const busy = { id: 1, sync_id: "J1", status: "ACCEPTED", scheduled_date: at("2026-12-28", 7), estimated_duration_hours: 8, assigned_employee_sync_id: "E1" };
  const mine = sold({ sync_id: "J7", assigned_employee_sync_id: "E1", estimated_duration_hours: 16 });
  const { ctx } = page({ jobs: [busy, mine] });
  const r = ctx.storedOpenDay(mine, ctx.openDayBooked());
  assert.equal(r.found.day, "2026-12-29", "Mon 28 is J1's; Tue 29 + Wed 30 is free");
  assert.deepEqual(r.found.days, ["2026-12-29", "2026-12-30"]);
  assert.equal(ctx.storedOpenDayWords(r), `[openDayShort:${dayWord("2026-12-29")}|Ann]`);

  // Nobody on it: the first free person is named.
  const nobody = sold({ sync_id: "J8", assigned_employee_sync_id: null });
  assert.equal(ctx.storedOpenDayWords(ctx.storedOpenDay(nobody, ctx.openDayBooked())), `[openDayShort:${dayWord("2026-12-28")}|Bo]`);

  // Extra crew stored on the job must be free too.
  const extra = [{ job_sync_id: "J7", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" },
    { job_sync_id: "J9", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" }];
  const j9 = { id: 9, sync_id: "J9", status: "ACCEPTED", scheduled_date: at("2026-12-31"), estimated_duration_hours: 8, assigned_employee_sync_id: null };
  const p2 = page({ jobs: [busy, mine, j9], assignments: extra });
  const r2 = p2.ctx.storedOpenDay(mine, p2.ctx.openDayBooked());
  assert.equal(r2.found.day, "2026-12-29");
  assert.equal(p2.ctx.storedOpenDayWords(r2), `[openDayShort:${dayWord("2026-12-29")}|Ann, Bo]`);
  const mineLonger = { ...mine, estimated_duration_hours: 24 };
  assert.equal(p2.ctx.storedOpenDay(mineLonger, p2.ctx.openDayBooked()).found.day, "2027-01-01",
    "3 days from Tue 29 would reach Bo's Thu 31 on J9: Fri 1 Jan");

  // A day off counts once r129 answered.
  const p3 = page({ jobs: [busy, mine], ready: true, daysOff: [{ employee_sync_id: "E1", day: "2026-12-30" }] });
  assert.equal(p3.ctx.storedOpenDay(mine, p3.ctx.openDayBooked()).found.day, "2026-12-31");
});

test("nothing named: a date already, closed, cancelled, deleted, no right, extra crew unread, or no day found", () => {
  const { ctx } = page();
  const b = ctx.openDayBooked();
  assert.ok(ctx.storedOpenDay(sold({ sync_id: "J1", assigned_employee_sync_id: "E1" }), b), "control");
  for (const [why, o] of [
    ["a date", { scheduled_date: at("2027-01-04") }], ["declined", { status: "DECLINED" }], ["completed", { status: "COMPLETED" }],
    ["cancelled", { cancelled_at: "2026-12-20T10:00:00Z" }], ["deleted", { deleted_at: "2026-12-20T10:00:00Z" }],
  ]) assert.equal(ctx.storedOpenDay(sold({ sync_id: "J1", assigned_employee_sync_id: "E1", ...o }), b), null, why);
  assert.equal(ctx.storedOpenDay(null, b), null);
  assert.equal(page({ perm: false }).ctx.storedOpenDay(sold({ sync_id: "J1" }), b), null, "no SCHEDULE_AND_ASSIGN");
  assert.equal(page({ access: false }).ctx.storedOpenDay(sold({ sync_id: "J1" }), b), null,
    "before the extra crew are read a person may only look free");
  const allOff = [];
  for (let n = off.dayNumber("2026-12-28"); n < off.dayNumber("2026-12-28") + 120; n++) allOff.push({ employee_sync_id: "E1", day: off.dayIso(n) });
  const p = page({ ready: true, daysOff: allOff });
  assert.equal(p.ctx.storedOpenDay(sold({ sync_id: "J1", assigned_employee_sync_id: "E1" }), b), null, "no day in 90: nothing said");
  assert.equal(ctx.storedOpenDayWords(null), "");
});

test("the calendar's undated chips carry the day on a line of their own, and in the title", () => {
  const busy = { id: 1, sync_id: "J1", status: "ACCEPTED", scheduled_date: at("2026-12-28", 7), estimated_duration_hours: 8, assigned_employee_sync_id: "E1",
    customer_name: "Booked" };
  const mine = sold({ sync_id: "J7", assigned_employee_sync_id: "E1", address: "5 Elm St, Town" });
  const done = sold({ sync_id: "J8", status: "COMPLETED", assigned_employee_sync_id: "E1" });
  const asked = sold({ sync_id: "J9", assigned_employee_sync_id: "E1" });
  const { ctx, els } = page({ jobs: [busy, mine, done, asked], cancelAsked: (j) => j.sync_id === "J9" });
  ctx.renderUnscheduled();
  const h = els.calUnsched.innerHTML;
  const chip = (sid) => h.slice(h.indexOf(`data-unsched="${sid}"`), h.indexOf("</button>", h.indexOf(`data-unsched="${sid}"`)));
  const words = `[openDayShort:${dayWord("2026-12-29")}|Ann]`;
  assert.ok(chip("J7").includes(`<span class="cal-open-day">${words}</span>`), chip("J7"));
  assert.ok(chip("J7").includes(`title="C J7 · 5 Elm St, Town · ${words}"`), "the clipped line is whole in the title");
  assert.ok(!chip("J8").includes("cal-open-day"), "a finished job with no date gets no day");
  assert.ok(!chip("J9").includes("cal-open-day") && chip("J9").includes("alertCancelRequested"),
    "somebody who asked to cancel is not offered a day");
  assert.equal((h.match(/cal-open-day/g) || []).length, 1);

  const none = page({ jobs: [busy, mine], access: false });
  none.ctx.renderUnscheduled();
  assert.ok(!none.els.calUnsched.innerHTML.includes("cal-open-day"), "extra crew unread: chips as before");
  assert.ok(none.els.calUnsched.innerHTML.includes('title="C J7 · 5 Elm St, Town"'));
});

test("the alert names the day; the chip's second line is styled; days off redraw the alert; the words", () => {
  const dash = fn("renderDash");
  const block = dash.slice(dash.indexOf("if (alertOn('approved_unscheduled'))"), dash.indexOf("// The customer asked to cancel from their quote page."));
  assert.ok(block.length > 100, "found the alert's block");
  assert.match(block, /const open = storedOpenDayWords\(storedOpenDay\(j, booked\)\);/);
  assert.match(block, /text: tr\('alertTxtApprovedUnscheduled', days, name\(j\)\) \+ \(open \? ' (?:·|\\u00b7) ' \+ open : ''\),/);
  assert.match(block, /key:'approved_unscheduled:'\+j\.id, fp:j\.quote_approved_at/, "the alert's key and fingerprint are unchanged");
  assert.match(block, /if \(!booked\) booked = openDayBooked\(\);/, "read once, and only when an alert is raised");
  assert.match(DASH, /\.cal-side \.chip \.cal-open-day\{display:block;font-size:12px;color:var\(--muted\);/);
  assert.match(fn("loadCrewDaysOff"), /if \(crewDaysOffReady\) renderDash\(\);/);
  for (const lang of ["en", "es", "fr"]) {
    const m = /\bopenDayShort:'((?:[^'\\]|\\.)+)'/.exec(read(`website/js/i18n/${lang}.mjs`));
    assert.ok(m, lang);
    assert.equal((m[1].match(/%s/g) || []).length, 2, lang);
  }
});
