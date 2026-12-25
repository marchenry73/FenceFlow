// a747: the job sheet warns when somebody on the job is off on one of its days.
//
// a746 (crew days off, r129 NOT APPLIED) warned on the schedule's week by crew
// and in "Who's free this week", but the job sheet, where the lead is picked
// and the date typed, said nothing: a person could be booked on their own day
// off without a word where the booking is made. Now a line under the Schedule
// panel names who is off on which of the job's days, as the date, hours, lead
// and status stand on screen (saved or not).
//
// The pure rules, the page's own function (in a vm) and its wiring run here.
// No network, no browser, no database.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as off from "../website/js/lib/crew-days-off.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DASH = read("website/dashboard.html");
const fn = (name) => {
  const at = DASH.indexOf("function " + name + "("), end = DASH.indexOf("\n}", at);
  assert.ok(at > 0 && end > at, name);
  return DASH.slice(at, end + 2);
};
const tr = (k, ...a) => (a.length ? `[${k}:${a.join("|")}]` : `[${k}]`);

// ------------------------------------------------------------ the pure rules

test("a job's days: one per 8 hours, Sundays skipped after the first, at most 15", () => {
  // 25 Dec 2026 is a Friday.
  assert.deepEqual(off.siteDays("2026-12-25", 20), ["2026-12-25", "2026-12-26", "2026-12-28"], "Sunday 27th skipped");
  assert.deepEqual(off.siteDays("2026-12-27", 16), ["2026-12-27", "2026-12-28"], "a job started ON a Sunday keeps that day");
  assert.deepEqual(off.siteDays("2026-12-25", 0), ["2026-12-25"], "no estimate: its one day");
  assert.deepEqual(off.siteDays("2026-12-25", ""), ["2026-12-25"]);
  assert.deepEqual(off.siteDays("2026-12-25", -5), ["2026-12-25"]);
  assert.deepEqual(off.siteDays("2026-12-25", "8"), ["2026-12-25"], "the box's text is a number");
  assert.equal(off.siteDays("2026-12-25", 1e6).length, 15);
  assert.deepEqual(off.siteDays("", 8), []);
  assert.deepEqual(off.siteDays("2027-02-30", 8), []);
});

test("the same days as the calendar's own rule (jobSiteDays), across a month of starts", () => {
  const jobSiteDays = new Function("d", fn("jobSiteDays") + "\nreturn jobSiteDays;")((s) => new Date(s));
  for (let day = 1; day <= 31; day++) {
    for (const hours of [0, 4, 8, 9, 16, 20, 40, 47, 200]) {
      const start = new Date(2027, 0, day, 8);
      const page = jobSiteDays({ scheduled_date: start.toISOString(), estimated_duration_hours: hours }).map(off.localIso);
      assert.deepEqual(off.siteDays(off.localIso(start), hours), page, `Jan ${day}, ${hours} h`);
    }
  }
});

test("who on the job is off: each person once, lead first, only their own days", () => {
  const keys = off.offKeys([
    { employee_sync_id: "E1", day: "2026-12-28" },
    { employee_sync_id: "E2", day: "2026-12-25" }, { employee_sync_id: "E2", day: "2026-12-26" },
    { employee_sync_id: "E3", day: "2026-12-29" },
  ]);
  const days = off.siteDays("2026-12-25", 20);
  const people = [{ sync_id: "E2", name: "Bo" }, { sync_id: "E1", name: "Ann" }, { sync_id: "E2", name: "Bo" },
    { sync_id: "E3", name: "Cy" }, null, { sync_id: "" }];
  assert.deepEqual(off.offOnJob(keys, people, days), [
    { sync_id: "E2", name: "Bo", days: ["2026-12-25", "2026-12-26"] },
    { sync_id: "E1", name: "Ann", days: ["2026-12-28"] },
  ], "Cy is off the day after the job");
  assert.deepEqual(off.offOnJob(keys, people, []), []);
  assert.deepEqual(off.offOnJob(new Set(), people, days), []);
  assert.deepEqual(off.offOnJob(keys, null, days), []);
});

// ------------------------------------------------------------ the page's line

function sheet({ ready = true, perm = true, job = {}, onScreen = {}, assignments = [], daysOff = [] } = {}) {
  const el = (value = "") => ({ value, textContent: "", style: { display: "none" } });
  const els = {
    j_days_off_note: el(), j_status: el("ACCEPTED"), j_assigned_employee_id: el("E1"),
    j_scheduled_date: el("2026-12-25"), j_estimated_duration_hours: el("20"),
  };
  for (const [k, v] of Object.entries(onScreen)) els[k].value = v;
  const people = { E1: { sync_id: "E1", name: "Ann" }, E2: { sync_id: "E2", name: "Bo" }, E3: { sync_id: "E3", name: "" } };
  const ctx = {
    $: (id) => els[id], tr, dateLocale: () => "en-US",
    openJob: job === null ? null : { id: 7, sync_id: "J7", status: "ACCEPTED", assigned_employee_sync_id: "E1", ...job },
    crewDaysOffReady: ready, crewDaysOffKeys: off.offKeys(daysOff), jobAssignments: assignments,
    hasPerm: (p) => perm && p === "SCHEDULE_AND_ASSIGN", workerBySync: (id) => people[id] || null,
    offOnJob: off.offOnJob, siteDays: off.siteDays,
  };
  vm.createContext(ctx);
  vm.runInContext([fn("openAssignmentsFor"), fn("jobCrewList"), fn("daysOffDay"), fn("paintJobDaysOffNote")].join("\n"), ctx);
  ctx.paintJobDaysOffNote();
  return els.j_days_off_note;
}
const dayWord = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

test("the lead off on the job's third day is named, with the day", () => {
  const note = sheet({ daysOff: [{ employee_sync_id: "E1", day: "2026-12-28" }] });
  assert.equal(note.style.display, "");
  assert.equal(note.textContent, `⚠ [jobDaysOffBooked:[jobDaysOffWho:Ann|${dayWord("2026-12-28")}]]`);
});

test("the line follows what is on screen, saved or not", () => {
  const daysOff = [{ employee_sync_id: "E1", day: "2026-12-28" }];
  assert.equal(sheet({ daysOff, onScreen: { j_assigned_employee_id: "E2" } }).style.display, "none", "another lead picked");
  assert.equal(sheet({ daysOff, onScreen: { j_assigned_employee_id: "" } }).style.display, "none", "unassigned");
  assert.equal(sheet({ daysOff, onScreen: { j_estimated_duration_hours: "8" } }).style.display, "none", "a one-day job now");
  assert.equal(sheet({ daysOff, onScreen: { j_scheduled_date: "2026-12-29" } }).style.display, "none", "moved past the day off");
  assert.equal(sheet({ daysOff, onScreen: { j_scheduled_date: "" } }).style.display, "none", "no date");
  assert.equal(sheet({ daysOff, onScreen: { j_status: "DECLINED" } }).style.display, "none", "declined takes nobody's day");
  assert.equal(sheet({ daysOff, onScreen: { j_scheduled_date: "2026-12-28", j_estimated_duration_hours: "" } }).style.display, "",
    "moved onto the day off");
});

test("extra crew count too; each person once; unnamed people get a word", () => {
  const assignments = [
    { job_sync_id: "J7", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" },
    { job_sync_id: "J7", employee_sync_id: "E3", kind: "CREW", assigned_at: "2026-12-02" },
    { job_sync_id: "J7", employee_sync_id: "E1", kind: "CREW", assigned_at: "2026-12-03" },
    { job_sync_id: "J7", employee_sync_id: "E3", kind: "ACCESS", assigned_at: "2026-12-04" },
    { job_sync_id: "J8", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-12-01" },
    { job_sync_id: "J7", employee_sync_id: "E2", kind: "CREW", assigned_at: "2026-11-01", ended_at: "2026-11-02" },
  ];
  const note = sheet({ assignments, daysOff: [
    { employee_sync_id: "E2", day: "2026-12-25" }, { employee_sync_id: "E2", day: "2026-12-26" },
    { employee_sync_id: "E3", day: "2026-12-26" }, { employee_sync_id: "E1", day: "2026-12-26" },
  ] });
  const both = dayWord("2026-12-25") + "; " + dayWord("2026-12-26");
  assert.equal(note.textContent, `⚠ [jobDaysOffBooked:[jobDaysOffWho:Ann|${dayWord("2026-12-26")}], `
    + `[jobDaysOffWho:Bo|${both}], [jobDaysOffWho:[jobCrewUnnamed]|${dayWord("2026-12-26")}]]`);
  assert.equal(sheet({ assignments: assignments.filter((a) => a.kind === "ACCESS"),
    onScreen: { j_assigned_employee_id: "" }, daysOff: [{ employee_sync_id: "E3", day: "2026-12-26" }] }).style.display,
  "none", "let in to see the job is not crew on it");
});

test("nothing before r129 answered, without SCHEDULE_AND_ASSIGN, on a cancelled job, or with no job", () => {
  const daysOff = [{ employee_sync_id: "E1", day: "2026-12-25" }];
  assert.equal(sheet({ daysOff }).style.display, "", "control");
  assert.equal(sheet({ daysOff, ready: false }).style.display, "none");
  assert.equal(sheet({ daysOff, perm: false }).style.display, "none");
  assert.equal(sheet({ daysOff, job: { cancelled_at: "2026-12-20T10:00:00Z" } }).style.display, "none");
  assert.equal(sheet({ daysOff, job: null }).style.display, "none");
});

test("a line already showing is emptied when the warning goes", () => {
  const els = { j_days_off_note: { textContent: "⚠ old", style: { display: "" } }, j_scheduled_date: { value: "2026-12-25" } };
  const ctx = { $: (id) => els[id], tr, openJob: null, crewDaysOffReady: true, crewDaysOffKeys: new Set(), jobAssignments: [],
    hasPerm: () => true, workerBySync: () => null, offOnJob: off.offOnJob, siteDays: off.siteDays };
  vm.createContext(ctx);
  vm.runInContext(fn("paintJobDaysOffNote"), ctx);
  ctx.paintJobDaysOffNote();
  assert.equal(els.j_days_off_note.textContent, "");
  assert.equal(els.j_days_off_note.style.display, "none");
});

// ------------------------------------------------------------------ wiring

test("the page wires it: the line, every repaint, the inputs, the words", () => {
  assert.match(DASH, /<p class="sub" id="j_days_off_note" role="status" style="display:none;margin:8px 0 0;color:var\(--warn-fg\)"><\/p>/);
  assert.match(DASH, /import \{[^}]*\bsiteDays, offOnJob \} from '\.\/js\/lib\/crew-days-off\.mjs';/);
  // showJob, the lead's picker (sel.onchange), a crew change and a language
  // change all run renderJobCrewAccess, which paints the line first, before
  // any early return.
  const rjca = fn("renderJobCrewAccess");
  const paintAt = rjca.indexOf("paintJobDaysOffNote();"), returnAt = rjca.indexOf("box.style.display = 'none'; return;");
  assert.ok(returnAt > 0, "landmark: the return for anyone who does not assign");
  assert.ok(paintAt > 0 && paintAt < returnAt, "painted before that early return");
  assert.match(DASH, /sel\.onchange = renderJobCrewAccess;/);
  assert.match(fn("loadCrewDaysOff"), /renderDaysOff\(\); renderCrewAvailability\(\); renderCal\(\); paintJobDaysOffNote\(\);/,
    "the days off arriving repaint an open sheet");
  assert.match(DASH, /\$\('j_status'\)\.addEventListener\('change', paintJobDaysOffNote\);/);
  assert.match(DASH, /\$\('j_scheduled_date'\)\.addEventListener\('input', paintJobDaysOffNote\);/);
  assert.match(DASH, /\$\('j_estimated_duration_hours'\)\.addEventListener\('input', paintJobDaysOffNote\);/);
  const blanks = {};
  for (const lang of ["en", "es", "fr"]) {
    const t = read(`website/js/i18n/${lang}.mjs`);
    for (const k of ["jobDaysOffBooked", "jobDaysOffWho"]) {
      const m = new RegExp(`\\b${k}:'((?:[^'\\\\]|\\\\.)+)'`).exec(t);
      assert.ok(m, `${lang} ${k}`);
      const n = (m[1].match(/%s/g) || []).length;
      if (lang === "en") blanks[k] = n; else assert.equal(n, blanks[k], `${lang} ${k} blanks`);
    }
  }
  assert.deepEqual(blanks, { jobDaysOffBooked: 1, jobDaysOffWho: 2 });
});
