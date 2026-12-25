// a748: the job sheet offers the first open day for a job.
//
// The owner asked to receive the signed contract "and schedule them for the
// next available time". Nothing found that time: the office paged the calendar
// by eye. Now, while the date box is empty on a job that is still work to do,
// the Schedule panel says the first day from tomorrow on which the lead and
// extra crew (as picked on screen) are free for every day the job takes
// (booked on no other open job, not off once r129 answers), and "Use this
// date" fills the box (and the lead, when nobody was picked). Save books it.
//
// The pure rules, the page's own functions (in a vm) and the wiring run here.
// No network, no browser, no database.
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
const ann = { sync_id: "E1", name: "Ann" }, bo = { sync_id: "E2", name: "Bo" };
const crewOf = (j) => [j.assigned_employee_sync_id, ...(j.extra || [])];
const dayOf = (j) => j.day || "";

// ------------------------------------------------------------ the pure rules

test("who is booked when: other open jobs only, by the calendar's days", () => {
  // 28 Dec 2026 is a Monday.
  const jobs = [
    { sync_id: "J1", day: "2026-12-28", estimated_duration_hours: 16, assigned_employee_sync_id: "E1", extra: ["E2"] },
    { sync_id: "J2", day: "2026-12-31", estimated_duration_hours: 8, assigned_employee_sync_id: "E2", status: "DECLINED" },
    { sync_id: "J3", day: "2026-12-31", assigned_employee_sync_id: "E2", cancelled_at: "2026-12-20" },
    { sync_id: "J4", day: "2026-12-31", assigned_employee_sync_id: "E2", deleted_at: "2026-12-20" },
    { sync_id: "J5", day: "2026-12-31", assigned_employee_sync_id: "E2", status: "COMPLETED" },
    { sync_id: "J6", day: "", assigned_employee_sync_id: "E2" },
    { sync_id: "J7", day: "2027-01-02", estimated_duration_hours: 9, assigned_employee_sync_id: "E1" },
    { sync_id: "J8", day: "2027-01-05", assigned_employee_sync_id: null, extra: ["", null] },
    null,
  ];
  const b = bookedDays(jobs, dayOf, crewOf, "J7");
  assert.deepEqual([...b.get("E1")], ["2026-12-28", "2026-12-29"], "J7 is the job being booked: not counted");
  assert.deepEqual([...b.get("E2")], ["2026-12-28", "2026-12-29"], "declined, cancelled, deleted, finished and undated take no day");
  assert.equal(b.size, 2, "nobody on J8");
  assert.deepEqual([...bookedDays(jobs, dayOf, crewOf).get("E1")], ["2026-12-28", "2026-12-29", "2027-01-02", "2027-01-04"],
    "J7's 9 hours are two days, the Sunday skipped");
});

test("the lead picked: the first day they are free for the whole job, never a Sunday start", () => {
  const booked = new Map([["E1", new Set(["2026-12-28", "2026-12-30"])]]);
  // From Mon 28 Dec: Tue 29 is free but a 2-day job runs into Wed 30.
  const two = firstOpenDay({ fromIso: "2026-12-28", hours: 16, fixed: [ann], candidates: [ann, bo], booked, off: null });
  assert.deepEqual(two, { day: "2026-12-31", days: ["2026-12-31", "2027-01-01"], who: [ann] });
  const one = firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [ann], candidates: [], booked, off: null });
  assert.equal(one.day, "2026-12-29", "a one-day job fits between");
  // Sat 2 Jan booked: Sun 3 is never a start, so Mon 4.
  const sat = new Map([["E1", new Set(["2027-01-02"])]]);
  assert.equal(firstOpenDay({ fromIso: "2027-01-02", hours: 4, fixed: [ann], candidates: [], booked: sat }).day, "2027-01-04");
  // A Saturday start of a 2-day job runs over the Sunday to Monday.
  assert.deepEqual(firstOpenDay({ fromIso: "2027-01-02", hours: 16, fixed: [bo], candidates: [], booked: sat }).days,
    ["2027-01-02", "2027-01-04"]);
});

test("everyone on the job must be free; a day off counts as busy", () => {
  const booked = new Map([["E2", new Set(["2026-12-28"])]]);
  const offKeys = off.offKeys([{ employee_sync_id: "E1", day: "2026-12-29" }]);
  const r = firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [ann, bo, ann], candidates: [], booked, off: offKeys });
  assert.deepEqual(r, { day: "2026-12-30", days: ["2026-12-30"], who: [ann, bo] }, "Bo busy Mon, Ann off Tue; each once");
  assert.equal(firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [ann], candidates: [], booked, off: null }).day,
    "2026-12-28", "before r129 answers nobody is off");
});

test("nobody picked: the first free person on the list gets the day", () => {
  const booked = new Map([["E1", new Set(["2026-12-28"])], ["E2", new Set(["2026-12-29"])]]);
  const r = firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [], candidates: [ann, bo], booked, off: null });
  assert.deepEqual(r, { day: "2026-12-28", days: ["2026-12-28"], who: [bo] }, "Ann busy, Bo free on Monday");
  const long = firstOpenDay({ fromIso: "2026-12-28", hours: 16, fixed: [], candidates: [ann, bo], booked, off: null });
  assert.deepEqual(long, { day: "2026-12-29", days: ["2026-12-29", "2026-12-30"], who: [ann] }, "neither is free Mon+Tue");
});

test("nothing found: within the look-ahead only, nobody to ask, or a bad first day", () => {
  const all = new Set();
  for (let n = off.dayNumber("2026-12-28"); n < off.dayNumber("2026-12-28") + OPEN_DAY_LOOK_AHEAD; n++) all.add(off.dayIso(n));
  const booked = new Map([["E1", all]]);
  assert.equal(firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [ann], candidates: [bo], booked }), null,
    "the lead is busy every day: Bo is not offered over a lead already picked");
  assert.equal(OPEN_DAY_LOOK_AHEAD, 90);
  assert.equal(firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [], candidates: [], booked: new Map() }), null);
  assert.equal(firstOpenDay({ fromIso: "2026-12-28", hours: 8, fixed: [{ sync_id: "" }, null], candidates: [], booked: new Map() }), null);
  assert.equal(firstOpenDay({ fromIso: "", hours: 8, fixed: [ann], candidates: [], booked: new Map() }), null);
  assert.equal(firstOpenDay({ fromIso: "2027-02-30", hours: 8, fixed: [ann], candidates: [], booked: new Map() }), null);
});

// ------------------------------------------------------------ the page's line

// Today in the vm is fixed at Sun 27 Dec 2026, 15:00, so "from tomorrow" is Mon 28.
const NOW = new Date(2026, 11, 27, 15).getTime();
class FixedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}

function sheet({ perm = true, locked = false, job = {}, onScreen = {}, jobs = [], assignments = [], ready = false, daysOff = [], access = true } = {}) {
  const fired = [];
  const el = (value = "") => ({ value, textContent: "", style: { display: "none" }, disabled: false,
    dispatchEvent: (e) => fired.push([value, e.type]), focus() {} });
  const els = {
    j_open_day: el(), j_open_day_text: el(), j_open_day_use: el(),
    j_status: el("ACCEPTED"), j_assigned_employee_id: el("E1"), j_scheduled_date: el(""), j_estimated_duration_hours: el("16"),
  };
  els.j_assigned_employee_id.options = [{ value: "" }, { value: "E1" }, { value: "E2" }];
  for (const [k, v] of Object.entries(onScreen)) els[k].value = v;
  els.j_scheduled_date.disabled = locked;
  els.j_assigned_employee_id.dispatchEvent = (e) => fired.push(["lead:" + els.j_assigned_employee_id.value, e.type]);
  els.j_scheduled_date.dispatchEvent = (e) => fired.push(["date:" + els.j_scheduled_date.value, e.type]);
  const people = { E1: ann, E2: bo };
  const ctx = {
    $: (id) => els[id], tr, dateLocale: () => "en-US", Date: FixedDate, Event: class { constructor(t) { this.type = t; } },
    openJob: job === null ? null : { id: 7, sync_id: "J7", status: "ACCEPTED", assigned_employee_sync_id: "E1", ...job },
    jobs, jobAssignments: assignments, employees: [ann, bo], crewRoster: [],
    crewDaysOffReady: ready, crewDaysOffKeys: off.offKeys(daysOff), crewAccessReady: access,
    hasPerm: (p) => perm && p === "SCHEDULE_AND_ASSIGN", workerBySync: (id) => people[id] || null,
    assignableWorkers: (e) => e.filter((p) => p.is_active !== false),
    localIso: off.localIso, bookedDays, firstOpenDay, OPEN_DAY_LOOK_AHEAD,
  };
  vm.createContext(ctx);
  vm.runInContext("var jobOpenDayFound = null;\n" + [fn("openAssignmentsFor"), fn("localDayInput"), fn("daysOffDay"),
    fn("jobSidsOn"), fn("openDayBooked"), fn("openDayFor"), fn("openDayNames"), fn("paintJobOpenDay"), fn("useJobOpenDay")].join("\n"), ctx);
  ctx.paintJobOpenDay();
  return { els, ctx, fired };
}
const dayWord = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};
const at = (iso, h = 8) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, h).toISOString(); };

test("the lead's first open day, from tomorrow, around their other jobs (stored as moments)", () => {
  const jobs = [{ id: 1, sync_id: "J1", scheduled_date: at("2026-12-29", 7), estimated_duration_hours: 8, assigned_employee_sync_id: "E1" }];
  const { els } = sheet({ jobs });
  assert.equal(els.j_open_day.style.display, "flex");
  assert.equal(els.j_open_day_use.style.display, "");
  assert.equal(els.j_open_day_text.textContent,
    `[jobOpenDayFor:Ann|${dayWord("2026-12-30")}] [jobOpenDaySpan:2|${dayWord("2026-12-31")}]`,
    "Mon 28 + Tue 29 clashes with J1; Wed 30 + Thu 31 is free");
  const one = sheet({ jobs, onScreen: { j_estimated_duration_hours: "" } }).els.j_open_day_text.textContent;
  assert.equal(one, `[jobOpenDayFor:Ann|${dayWord("2026-12-28")}]`, "one day: no span words; today (Sunday) is never offered");
});

test("extra crew must be free too; a day off counts once r129 answered", () => {
  const assignments = [{ job_sync_id: "J7", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" },
    { job_sync_id: "J9", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" }];
  const jobs = [{ id: 9, sync_id: "J9", scheduled_date: at("2026-12-28"), assigned_employee_sync_id: null }];
  const { els } = sheet({ jobs, assignments, onScreen: { j_estimated_duration_hours: "8" } });
  assert.equal(els.j_open_day_text.textContent, `[jobOpenDayFor:Ann, Bo|${dayWord("2026-12-29")}]`, "Bo is extra crew on J9 Monday");
  const offToo = sheet({ jobs, assignments, onScreen: { j_estimated_duration_hours: "8" }, ready: true,
    daysOff: [{ employee_sync_id: "E1", day: "2026-12-29" }] }).els.j_open_day_text.textContent;
  assert.equal(offToo, `[jobOpenDayFor:Ann, Bo|${dayWord("2026-12-30")}]`);
  const notRead = sheet({ jobs, assignments, onScreen: { j_estimated_duration_hours: "8" }, ready: false,
    daysOff: [{ employee_sync_id: "E1", day: "2026-12-29" }] }).els.j_open_day_text.textContent;
  assert.equal(notRead, `[jobOpenDayFor:Ann, Bo|${dayWord("2026-12-29")}]`, "keys not trusted before r129 answered");
});

test("nobody picked: names who is free, and Use fills the lead and the date as if typed", () => {
  const jobs = [{ id: 1, sync_id: "J1", scheduled_date: at("2026-12-28"), estimated_duration_hours: 16, assigned_employee_sync_id: "E1" }];
  const s = sheet({ jobs, job: { assigned_employee_sync_id: null }, onScreen: { j_assigned_employee_id: "" } });
  assert.equal(s.els.j_open_day_text.textContent, `[jobOpenDayAny:${dayWord("2026-12-28")}|Bo] [jobOpenDaySpan:2|${dayWord("2026-12-29")}]`);
  s.ctx.useJobOpenDay();
  assert.equal(s.els.j_assigned_employee_id.value, "E2");
  assert.equal(s.els.j_scheduled_date.value, "2026-12-28");
  assert.deepEqual(s.fired, [["lead:E2", "change"], ["date:2026-12-28", "input"], ["date:2026-12-28", "change"]]);
});

test("Use keeps a lead already picked and fills only the date", () => {
  const s = sheet({ onScreen: { j_estimated_duration_hours: "8" } });
  s.ctx.useJobOpenDay();
  assert.equal(s.els.j_assigned_employee_id.value, "E1");
  assert.equal(s.els.j_scheduled_date.value, "2026-12-28");
  assert.deepEqual(s.fired.map((f) => f[1]), ["input", "change"]);
});

test("no open day: said, with no button", () => {
  const jobs = [{ id: 1, sync_id: "J1", scheduled_date: at("2026-12-28"), estimated_duration_hours: 8 * 200, assigned_employee_sync_id: "E1" }];
  // 200 days of estimate are capped at 15 site days, so make Ann off for the rest.
  const daysOff = [];
  for (let n = off.dayNumber("2026-12-28"); n < off.dayNumber("2026-12-28") + 120; n++) daysOff.push({ employee_sync_id: "E1", day: off.dayIso(n) });
  const { els } = sheet({ jobs, ready: true, daysOff });
  assert.equal(els.j_open_day_text.textContent, "[jobOpenDayNone:90|Ann]");
  assert.equal(els.j_open_day_use.style.display, "none");
  assert.equal(els.j_open_day.style.display, "flex");
});

test("nothing with a date on screen, a closed job, no right to set the date, or no job", () => {
  assert.equal(sheet().els.j_open_day.style.display, "flex", "control");
  for (const [why, opts] of [
    ["a date typed", { onScreen: { j_scheduled_date: "2027-01-04" } }],
    ["declined on screen", { onScreen: { j_status: "DECLINED" } }],
    ["completed on screen", { onScreen: { j_status: "COMPLETED" } }],
    ["cancelled", { job: { cancelled_at: "2026-12-20T10:00:00Z" } }],
    ["no SCHEDULE_AND_ASSIGN", { perm: false }],
    ["the date box locked", { locked: true }],
    ["no job", { job: null }],
    ["the extra crew not read (a750)", { access: false }],
  ]) {
    const { els } = sheet(opts);
    assert.equal(els.j_open_day.style.display, "none", why);
    assert.equal(els.j_open_day_text.textContent, "", why);
    assert.equal(els.j_open_day_use.style.display, "none", why);
  }
});

// ------------------------------------------------------------------ wiring

test("the page wires it: the line, the button, every repaint, the words", () => {
  assert.match(DASH, /<div id="j_open_day" style="display:none;[^"]*">\s*<span class="sub" id="j_open_day_text" role="status"/);
  assert.match(DASH, /<button type="button" class="btn btn-sm btn-grey" id="j_open_day_use" data-t="jobOpenDayUse" style="min-height:44px">/);
  assert.match(DASH, /import \{ bookedDays, firstOpenDay, OPEN_DAY_LOOK_AHEAD \} from '\.\/js\/lib\/first-open-day\.mjs';/);
  const rjca = fn("renderJobCrewAccess");
  const paintAt = rjca.indexOf("paintJobOpenDay();"), returnAt = rjca.indexOf("box.style.display = 'none'; return;");
  assert.ok(paintAt > 0 && paintAt < returnAt, "showJob, the lead's picker and a language change repaint it, before the early return");
  assert.match(fn("loadCrewDaysOff"), /paintJobDaysOffNote\(\); paintJobOpenDay\(\);/, "days off arriving repaint it");
  assert.match(DASH, /\$\('j_status'\)\.addEventListener\('change', paintJobOpenDay\);/);
  assert.match(DASH, /\$\('j_scheduled_date'\)\.addEventListener\('input', paintJobOpenDay\);/);
  assert.match(DASH, /\$\('j_estimated_duration_hours'\)\.addEventListener\('input', paintJobOpenDay\);/);
  assert.match(DASH, /\$\('j_open_day_use'\)\.addEventListener\('click', useJobOpenDay\);/);
  const want = { jobOpenDayFor: 2, jobOpenDayAny: 2, jobOpenDaySpan: 2, jobOpenDayUse: 0, jobOpenDayNone: 2, jobOpenDayAnyone: 0 };
  for (const lang of ["en", "es", "fr"]) {
    const t = read(`website/js/i18n/${lang}.mjs`);
    for (const [k, n] of Object.entries(want)) {
      const m = new RegExp(`\\b${k}:'((?:[^'\\\\]|\\\\.)+)'`).exec(t);
      assert.ok(m, `${lang} ${k}`);
      assert.equal((m[1].match(/%s/g) || []).length, n, `${lang} ${k} blanks`);
    }
  }
});
