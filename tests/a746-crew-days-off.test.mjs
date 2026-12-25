// a746: crew days off (r129, NOT APPLIED).
//
// Nobody could write down that a crew member is off on a day, so the week by
// crew showed them as free and a job could be booked on them with no word.
// Now: the Crew tab's "Days off" panel marks and removes days (owner, manager,
// foreman: SCHEDULE_AND_ASSIGN); the week by crew hatches a day off and frames
// it red when that person is booked on it; "Who's free this week" says who is
// off, and who is booked on a day off.
//
// The pure rules, the page's own functions (in a vm, on a fake database) and
// r129's text run here. No network, no browser, no database.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as off from "../website/js/lib/crew-days-off.mjs";
import { crewWeek, clashCount, offBookedCount, NOBODY } from "../website/js/lib/cal-crew.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const DASH = read("website/dashboard.html");
const SQL = read("supabase_r129_crew_days_off.sql");
const region = (from, to) => {
  const i = DASH.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = DASH.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return DASH.slice(i, j);
};
const fn = (name) => {
  const at = DASH.indexOf("function " + name + "("), end = DASH.indexOf("\n}", at);
  assert.ok(at > 0 && end > at, name);
  return DASH.slice(at, end + 2);
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// The page's objects are made inside a vm: compare them as plain data.
const plain = (v) => JSON.parse(JSON.stringify(v));
const tr = (k, ...a) => (a.length ? `[${k}:${a.join("|")}]` : `[${k}]`);

// ------------------------------------------------------------ the pure rules

test("a day is a real calendar day or nothing", () => {
  assert.equal(off.dayIso(off.dayNumber("2026-12-25")), "2026-12-25");
  assert.equal(off.dayNumber("2026-12-26") - off.dayNumber("2026-12-25"), 1);
  assert.equal(off.dayNumber("2027-02-29"), null, "no 29 February in 2027");
  assert.equal(off.dayNumber("2028-02-29") !== null, true);
  for (const bad of ["", null, undefined, "12/25/2026", "2026-13-01", "2026-12-25T00:00:00Z"]) assert.equal(off.dayNumber(bad), null, String(bad));
  assert.equal(off.localIso(new Date(2026, 0, 5, 23, 30)), "2026-01-05", "the local day, never the UTC one");
});

test("the form is checked the way r129 checks it", () => {
  const today = "2026-12-25";
  const ok = (f) => off.checkDaysOff({ who: "E1", note: "", ...f }, today);
  assert.deepEqual(ok({ from: "2026-12-28", to: "2026-12-30" }), { ok: true, from: "2026-12-28", to: "2026-12-30", days: 3 });
  assert.deepEqual(ok({ from: "2026-12-28", to: "" }), { ok: true, from: "2026-12-28", to: "2026-12-28", days: 1 }, "no last day: one day");
  assert.equal(ok({ from: "2026-12-28", to: "2026-12-28" }).days, 1);
  assert.equal(off.checkDaysOff({ who: " ", from: "2026-12-28" }, today).why, "who");
  assert.equal(ok({ from: "" }).why, "dates");
  assert.equal(ok({ from: "2026-02-30" }).why, "dates");
  assert.equal(ok({ from: "2026-12-30", to: "2026-12-28" }).why, "order");
  assert.equal(ok({ from: "2027-01-01", to: "2027-03-01" }).days, 60, "60 days is the most (59 days apart, r129)");
  assert.equal(ok({ from: "2027-01-01", to: "2027-03-02" }).why, "tooMany");
  assert.equal(ok({ from: "2027-01-01", to: "2027-02-29" }).why, "dates");
  assert.equal(ok({ from: "2026-11-24" }).ok, true, "31 days back is allowed");
  assert.equal(ok({ from: "2026-11-23" }).why, "range", "32 days back");
  assert.equal(ok({ from: "2026-11-23", to: "2026-11-25" }).why, "range");
  assert.equal(ok({ from: "2027-12-29" }).ok, true, "369 days ahead is allowed");
  assert.equal(ok({ from: "2027-12-29", to: "2027-12-30" }).why, "range", "370 days ahead");
  assert.equal(ok({ from: "2028-01-29" }).why, "range", "400 days ahead: beyond what the page's one read shows");
  assert.equal(ok({ from: "2026-12-28", note: "x".repeat(201) }).why, "note");
  assert.equal(ok({ from: "2026-12-28", note: " " + "x".repeat(200) + " " }).ok, true, "spaces around do not count");
});

test("the lib's limits are r129's limits", () => {
  assert.match(SQL, /if p_to - p_from > 59 then/);
  assert.equal(off.DAYS_OFF_MOST, 60);
  // One day of slack on the server: its current_date is the UTC day, a day
  // ahead of the office's in the evening, so the page's own edge never meets
  // a server refusal worded in English (review 25 Dec).
  assert.match(SQL, new RegExp(`p_from < current_date - ${off.DAYS_OFF_BACK + 1} or p_to > current_date \\+ ${off.DAYS_OFF_AHEAD + 1}`));
  assert.match(SQL, /length\(clean\) > 200/);
  assert.match(SQL, /check \(note is null or length\(note\) <= 200\)/);
});

test("every day the form may mark is inside the page's one read (review 25 Dec)", () => {
  // At 400 ahead and a read of a week back to 393 ahead, days 394-400 were
  // marked and never listed (so never removable), and a week paged back more
  // than 7 days showed nobody off.
  const m = /const DAYS_OFF_READ_BACK = (\d+), DAYS_OFF_READ_AHEAD = (\d+);/.exec(DASH);
  assert.ok(m, "the page's read window");
  assert.equal(+m[1], off.DAYS_OFF_BACK, "read back as far as the form marks");
  assert.equal(+m[2], off.DAYS_OFF_AHEAD, "read ahead as far as the form marks");
  assert.ok(+m[1] + +m[2] <= 400, "still one read r129 answers");
  assert.match(SQL, /p_to - p_from between 0 and 400/);
});

test("marking days with no note keeps a note already there (review 25 Dec)", () => {
  // 'doctor' on Tuesday, then the whole week marked with no note: the upsert
  // wrote the null over it. The header promises 'note kept or replaced'.
  assert.match(SQL, /do update set note = coalesce\(excluded\.note, crew_days_off\.note\)/);
  assert.doesNotMatch(SQL, /do update set note = excluded\.note/);
});

test("keys, and days in a row with one note folded into one run", () => {
  const rows = [
    { employee_sync_id: "E1", day: "2026-12-28", note: "Away" },
    { employee_sync_id: "E1", day: "2026-12-29", note: "Away" },
    { employee_sync_id: "E1", day: "2026-12-30", note: "Doctor" },
    { employee_sync_id: "E1", day: "2027-01-04", note: "Doctor" },
    { employee_sync_id: "E2", day: "2026-12-28", note: null },
    { employee_sync_id: "E2", day: "2026-12-20", note: null },
    { employee_sync_id: "", day: "2026-12-28" },
    { employee_sync_id: "E3", day: "nonsense" },
  ];
  const keys = off.offKeys(rows);
  assert.equal(keys.size, 6);
  assert.ok(off.isOff(keys, "E1", "2026-12-29"));
  assert.ok(!off.isOff(keys, "E1", "2026-12-31"));
  assert.ok(!off.isOff(keys, "", "2026-12-28"));
  assert.ok(!off.isOff(null, "E1", "2026-12-29"));
  const names = { E1: "Ann", E2: "bob" };
  const runs = off.offRuns(rows, (id) => names[id], "2026-12-25");
  assert.deepEqual(runs.map((r) => [r.name, r.from, r.to, r.days, r.note]), [
    ["Ann", "2026-12-28", "2026-12-29", 2, "Away"],
    ["bob", "2026-12-28", "2026-12-28", 1, ""],
    ["Ann", "2026-12-30", "2026-12-30", 1, "Doctor"],
    ["Ann", "2027-01-04", "2027-01-04", 1, "Doctor"],
  ], "a new note or a gap starts a new run; a run over by today is left out");
  assert.equal(off.offRuns(rows, (id) => names[id], null).length, 5);
  assert.deepEqual(off.offRuns(null, null, null), []);
});

test("r129 not run yet is told apart from a real failure", () => {
  assert.equal(off.daysOffNotThere({ code: "PGRST202", message: "Could not find the function" }), true);
  assert.equal(off.daysOffNotThere({ code: "42883" }), true);
  assert.equal(off.daysOffNotThere({ code: "42501", message: "permission" }), false);
  assert.equal(off.daysOffNotThere({ code: "57014", message: "timeout" }), false);
  assert.equal(off.daysOffNotThere(null), false);
});

// ------------------------------------------------------------- the week grid

const ann = { sync_id: "E1", name: "Ann" }, bob = { sync_id: "E2", name: "Bob" };
const week = (...days) => Array.from({ length: 7 }, (_, i) => days[i] || []);
const crewOf = (j) => j.crew;

test("a day off is marked; booked on it is flagged; nobody's row is never off", () => {
  const a = { id: 1, crew: [ann] }, no = { id: 2, crew: [bob], status: "DECLINED" }, open = { id: 3, crew: [] };
  const days = week([], [{ j: a, cont: false }], [{ j: no, cont: false }, { j: open, cont: false }]);
  const offOn = (id, i) => (id === "E1" && (i === 1 || i === 4)) || (id === "E2" && i === 2) || (id === NOBODY);
  const rows = crewWeek(days, crewOf, [ann, bob], (j) => j.status !== "DECLINED", offOn);
  const r = (id) => rows.find((x) => x.id === id);
  assert.deepEqual(r("E1").off, [false, true, false, false, true, false, false]);
  assert.deepEqual(r("E1").offBooked, [false, true, false, false, false, false, false], "Monday: off and on a job");
  assert.deepEqual(r("E2").offBooked, Array(7).fill(false), "a declined job takes nobody's day");
  assert.ok(r("E2").off[2]);
  assert.deepEqual(r(NOBODY).off, Array(7).fill(false));
  assert.equal(offBookedCount(rows), 1);
  assert.equal(clashCount(rows), 0, "a day off is not a double booking");
  const before = crewWeek(days, crewOf, [ann, bob], (j) => j.status !== "DECLINED");
  assert.deepEqual(before.map((x) => x.off), rows.map(() => Array(7).fill(false)), "without days off nobody is off");
  assert.equal(offBookedCount(before), 0);
});

const CREW_FN = region("function calCrewHtml(", "\n/** Phone month");
function drawCrew({ people, jobs, offOn }) {
  const ctx = {
    crewWeek, clashCount, offBookedCount, CAL_NOBODY: NOBODY, esc, tr,
    employees: people, crewRoster: [], assignableWorkers: (e) => e.filter((p) => p.is_active !== false),
    stageOf: () => "Scheduled", CAL_STAGE: { Scheduled: "var(--x)" }, stageLabel: (s) => s, askedToCancel: () => false,
  };
  vm.createContext(ctx);
  vm.runInContext(CREW_FN, ctx);
  const key = (dt) => dt.getFullYear() + "-" + dt.getMonth() + "-" + dt.getDate();
  const byDay = new Map();
  for (const [dayOffset, entry] of jobs) {
    const dt = new Date(2026, 11, 20 + dayOffset);
    (byDay.get(key(dt)) || byDay.set(key(dt), []).get(key(dt))).push(entry);
  }
  return ctx.calCrewHtml(new Date(2026, 11, 20), byDay, key, (j) => j.crew, new Date(2026, 11, 1),
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], offOn);
}

test("the page hatches a day off and frames a booked one red, by the cell's own date", () => {
  const a = { id: 11, customer_name: "Smith", crew: [ann] };
  const asked = [];
  const offOn = (id, iso) => { asked.push(id + "|" + iso); return id === "E1" && (iso === "2026-12-21" || iso === "2026-12-23"); };
  const { html, offBooked, clashes } = drawCrew({ people: [ann, bob], jobs: [[1, { j: a, cont: false }]], offOn });
  assert.equal(offBooked, 1);
  assert.equal(clashes, 0);
  assert.ok(asked.includes("E2|2026-12-26"), "asked by the person's sync id and the cell's YYYY-MM-DD");
  assert.match(html, /<div class="day has-ev clash off" data-date="2026-12-21"><div class="clashnote">⚠ \[calCrewOffBooked\]<\/div>/);
  assert.match(html, /<div class="day off" data-date="2026-12-23"><div class="offnote">\[calCrewOff\]<\/div>/);
  assert.equal((html.match(/ off"/g) || []).length, 2);
  const plain = drawCrew({ people: [ann, bob], jobs: [[1, { j: a, cont: false }]] });
  assert.doesNotMatch(plain.html, /offnote| off"|calCrewOffBooked/, "no days off read: drawn as before");
  assert.equal(plain.offBooked, 0);
});

test("renderCal hands the grid the days off only once they were read, and counts them in the note", () => {
  const cal = region("function renderCal(){", "// Drag-and-drop rescheduling.");
  assert.match(cal, /crewDaysOffReady \? \(id, iso\) => isOff\(crewDaysOffKeys, id, iso\) : undefined\);/);
  assert.match(cal, /tr\(drawn\.offBooked === 1 \? 'calCrewOffBookedSing' : 'calCrewOffBookedPlur', drawn\.offBooked\)/);
  assert.match(cal, /crewNote\.className = 'cal-crew-note' \+ \(drawn\.clashes \|\| drawn\.offBooked \? ' warn' : ''\);/);
});

// --------------------------------------------------------- who is free

function free(daysOff) {
  const els = { crewFreeRows: {}, crewFreeEmpty: { style: {} } };
  const now = new Date(2026, 11, 15, 9).getTime();
  const Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } };
  const jobs = [{ sync_id: "J1", status: "ACCEPTED", customer_name: "Pat", assigned_employee_sync_id: "E1",
    scheduled_date: new Date(2026, 11, 17).toISOString(), estimated_duration_hours: 8 }];
  const state = daysOff ? `const crewDaysOffReady = true, crewDaysOffKeys = new Set(${JSON.stringify(daysOff)});` : "";
  new Function("$", "employees", "jobs", "jobAssignments", "d", "Date", "esc", "tr", "dateLocale",
    [state, fn("jobSiteDays"), fn("openAssignmentsFor"), fn("renderCrewAvailability"), "renderCrewAvailability();"].join("\n"))(
    (id) => els[id], [{ name: "Lee", sync_id: "E1" }, { name: "Sam", sync_id: "E2" }], jobs, [],
    (s) => new Clock(s), Clock, esc, tr, () => "en-US");
  return Object.fromEntries(els.crewFreeRows.innerHTML.split("</tr>").filter(Boolean).map((r) => [/<td>(\w+)/.exec(r)[1], r]));
}

test("who is free: somebody off is not 'free all week', and a job on a day off is flagged", () => {
  const before = free(null);
  assert.match(before.Sam, /crewFreeAllWeek/, "control: Sam is free all week");
  const rows = free(["E2|2026-12-16", "E1|2026-12-17", "E1|2026-12-18"]);
  const day = (n) => new Date(2026, 11, n).toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
  assert.doesNotMatch(rows.Sam, /crewFreeAllWeek/);
  assert.ok(rows.Sam.includes(`<span class="pill wait">[crewOffDays:${day(16)}]</span>`), rows.Sam);
  assert.match(rows.Lee, /Pat \(/, "Lee's job is still listed");
  assert.ok(rows.Lee.includes(`<span class="pill no">⚠ [crewOffBooked:${day(17)}]</span>`), "Thursday: booked on a day off");
  assert.ok(rows.Lee.includes(`<span class="pill wait">[crewOffDays:${day(18)}]</span>`), "Friday: just off");
  const outside = free(["E2|2026-12-30"]);
  assert.match(outside.Sam, /crewFreeAllWeek/, "a day off next month does not touch this week");
});

// ------------------------------------------------------------ the panel

const PANEL = region("/* CREW DAYS OFF (supabase_r129", "// Three weeks with no shift");

function panel({ perm = true, answer = () => ({ data: [], error: null }), people = [ann, bob] } = {}) {
  const el = () => ({ style: {}, value: "", innerHTML: "", textContent: "", disabled: false, className: "", isConnected: true,
    querySelectorAll: () => [] });
  const els = Object.fromEntries(["daysOffPanel", "daysOffWho", "daysOffFrom", "daysOffTo", "daysOffNote", "daysOffAdd", "daysOffMsg", "daysOffList"].map((k) => [k, el()]));
  const calls = [], said = [], painted = [];
  const ctx = {
    $: (id) => els[id], esc, tr, console: { warn() {} }, Date, Number, String, Set,
    hasPerm: (p) => perm && p === "SCHEDULE_AND_ASSIGN",
    db: { rpc: async (name, args) => { calls.push([name, args]); return answer(name, args); } },
    msg: (id, text, kind) => said.push([id, text, kind]),
    employees: people, crewRoster: [], assignableWorkers: (e) => e.filter((p) => p.is_active !== false),
    workerBySync: (id) => people.find((p) => p.sync_id === id) || null, dateLocale: () => "en-US",
    renderCrewAvailability: () => painted.push("free"), renderCal: () => painted.push("cal"),
    paintJobDaysOffNote: () => painted.push("job"), paintJobOpenDay: () => painted.push("open"),
    renderDash: () => painted.push("dash"),
    ...off,
  };
  vm.createContext(ctx);
  vm.runInContext("var crewDaysOff = [], crewDaysOffKeys = new Set(), crewDaysOffReady = false;\n" + PANEL, ctx);
  const get = (expr) => vm.runInContext(expr, ctx);
  return { ctx, els, calls, said, painted, get };
}

test("the panel shows only to someone who schedules, once r129 answered", async () => {
  const notRun = panel({ answer: () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) });
  await notRun.ctx.loadCrewDaysOff();
  assert.equal(notRun.els.daysOffPanel.style.display, "none", "r129 not run: no panel");
  assert.equal(notRun.get("crewDaysOffReady"), false);
  assert.deepEqual(notRun.painted, ["free", "cal", "job", "open"], "the week and an open job sheet are drawn again (a747, a748)");

  const crew = panel({ perm: false });
  await crew.ctx.loadCrewDaysOff();
  assert.equal(crew.calls.length, 0, "a login that does not schedule never asks");
  assert.equal(crew.els.daysOffPanel.style.display, "none");

  const office = panel({ answer: () => ({ data: [{ employee_sync_id: "E2", day: "2099-01-05", note: "Away <b>" }], error: null }) });
  await office.ctx.loadCrewDaysOff();
  const [name, args] = office.calls[0];
  assert.equal(name, "crew_days_off_between");
  assert.match(args.p_from, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(off.dayNumber(args.p_to) - off.dayNumber(args.p_from), 400, "a month back to 369 days ahead: the most r129 answers");
  assert.match(SQL, /p_to - p_from between 0 and 400/);
  assert.equal(office.els.daysOffPanel.style.display, "");
  assert.deepEqual(office.painted, ["free", "cal", "job", "open", "dash"],
    "once read, the alerts are drawn again too: their first open day can move (a750)");
  assert.ok(office.get("crewDaysOffKeys").has("E2|2099-01-05"));
  assert.match(office.els.daysOffWho.innerHTML, /<option value="">\[daysOffPick\]<\/option><option value="E1">Ann<\/option><option value="E2">Bob<\/option>/);
  assert.match(office.els.daysOffList.innerHTML, /<b>Bob<\/b>/);
  assert.match(office.els.daysOffList.innerHTML, /Away &lt;b&gt;/, "the note is escaped");
  assert.match(office.els.daysOffList.innerHTML, /data-daysoff="0">\[daysOffRemove\]<\/button>/);
});

test("a read that fails keeps the last list and says so", async () => {
  let fail = false;
  const p = panel({ answer: () => (fail ? { data: null, error: { code: "57014", message: "timeout" } }
    : { data: [{ employee_sync_id: "E1", day: "2099-01-05", note: null }], error: null }) });
  await p.ctx.loadCrewDaysOff();
  fail = true;
  await p.ctx.loadCrewDaysOff();
  assert.equal(p.get("crewDaysOffReady"), true);
  assert.ok(p.get("crewDaysOffKeys").has("E1|2099-01-05"), "the last answer is kept");
  assert.match(p.els.daysOffList.innerHTML, /\[daysOffStale\]/);
  const first = panel({ answer: () => ({ data: null, error: { code: "57014", message: "timeout" } }) });
  await first.ctx.loadCrewDaysOff();
  assert.equal(first.els.daysOffPanel.style.display, "none", "nothing ever read: no panel");
});

test("marking days off: checked first, sent once, the list read again", async () => {
  const p = panel({ answer: (name) => (name === "set_crew_days_off" ? { data: 3, error: null } : { data: [], error: null }) });
  await p.ctx.loadCrewDaysOff();
  p.calls.length = 0;
  p.els.daysOffWho.value = "";
  p.els.daysOffFrom.value = "2099-01-05";
  await p.ctx.addDaysOff();
  assert.equal(p.calls.length, 0, "nobody picked: nothing sent");
  assert.deepEqual(p.said.at(-1), ["daysOffMsg", "[daysOffWhy_who]", "err"]);

  const today = off.localIso(new Date());
  const plus = (n) => off.dayIso(off.dayNumber(today) + n);
  p.els.daysOffWho.value = "E1";
  p.els.daysOffFrom.value = plus(3);
  p.els.daysOffTo.value = plus(1);
  await p.ctx.addDaysOff();
  assert.equal(p.calls.length, 0);
  assert.deepEqual(p.said.at(-1), ["daysOffMsg", "[daysOffWhy_order]", "err"]);

  p.els.daysOffTo.value = plus(5);
  p.els.daysOffNote.value = "  Away  ";
  await p.ctx.addDaysOff();
  assert.deepEqual(plain(p.calls[0]), ["set_crew_days_off", { p_employee: "E1", p_from: plus(3), p_to: plus(5), p_note: "Away" }]);
  assert.equal(p.calls[1][0], "crew_days_off_between", "the list is read again");
  assert.ok(p.said.some(([, t, k]) => t === "[daysOffSavedPlur:Ann|3]" && k === "ok"));
  assert.equal(p.els.daysOffFrom.value, "", "the form is emptied");
  assert.equal(p.els.daysOffAdd.disabled, false);
});

test("a refused save is said, and the form is kept", async () => {
  const p = panel({ answer: (name) => (name === "set_crew_days_off"
    ? { data: null, error: { code: "42501", message: "This login can only mark its own days off." } } : { data: [], error: null }) });
  await p.ctx.loadCrewDaysOff();
  const today = off.localIso(new Date());
  p.els.daysOffWho.value = "E2";
  p.els.daysOffFrom.value = off.dayIso(off.dayNumber(today) + 2);
  await p.ctx.addDaysOff();
  assert.deepEqual(p.said.at(-1), ["daysOffMsg", "[daysOffSaveFailed] This login can only mark its own days off.", "err"]);
  assert.notEqual(p.els.daysOffFrom.value, "");
  assert.equal(p.els.daysOffAdd.disabled, false);
});

test("Remove clears exactly the run shown", async () => {
  const rows = [{ employee_sync_id: "E2", day: "2099-01-05", note: "Away" }, { employee_sync_id: "E2", day: "2099-01-06", note: "Away" },
    { employee_sync_id: "E2", day: "2099-01-07", note: "Doctor" }];
  const p = panel({ answer: (name) => (name === "clear_crew_days_off" ? { data: 2, error: null } : { data: rows, error: null }) });
  await p.ctx.loadCrewDaysOff();
  const shown = p.get("crewDaysOffShown");
  assert.equal(shown.length, 2);
  await p.ctx.removeDaysOff(shown[0], null);
  assert.deepEqual(plain(p.calls.find((c) => c[0] === "clear_crew_days_off")),
    ["clear_crew_days_off", { p_employee: "E2", p_from: "2099-01-05", p_to: "2099-01-06" }], "not the doctor's day");
  assert.ok(p.said.some(([, t]) => t === "[daysOffRemoved:Bob]"));
});

test("the page wires it: loaded after the first paint, button, language repaint, styles in theme tokens", () => {
  assert.match(DASH, /renderAccessRequests\(\);\n(\s*\/\/.*\n)*\s*loadCrewDaysOff\(\);/);
  assert.match(DASH, /\$\('daysOffAdd'\)\.addEventListener\('click', addDaysOff\);/);
  assert.match(DASH, /case 'crew': +return \[renderEmployees, renderCrewAvailability, renderAccessRequests, renderDaysOff\];/);
  assert.match(DASH, /<div class="panel" id="daysOffPanel" style="margin-top:12px;display:none">/);
  for (const id of ["daysOffWho", "daysOffFrom", "daysOffTo", "daysOffNote"]) assert.match(DASH, new RegExp(`<label for="${id}" data-t="`));
  const css = DASH.split("\n").filter((l) => /\.day\.off|offnote|daysoff-row/.test(l) && /\{/.test(l));
  assert.equal(css.length, 4);
  for (const line of css) assert.doesNotMatch(line, /#[0-9a-fA-F]{3,8}\b|rgb\(/, `raw colour in: ${line.trim()}`);
  // 44px on a phone comes from the page's one phone rule for every .btn (a341).
  assert.match(DASH, /\.daysoff-row \.btn\{flex:none\}/);
  assert.match(DASH, /class="btn btn-sm btn-grey" data-daysoff="/);
});

test("every new word is in English, Spanish and French, with the same blanks", () => {
  const keys = ["calCrewOff", "calCrewOffBooked", "calCrewOffBookedSing", "calCrewOffBookedPlur", "crewOffDays", "crewOffBooked",
    "daysOffHead", "daysOffBody", "daysOffWho", "daysOffFrom", "daysOffTo", "daysOffNote", "daysOffAddBtn", "daysOffPick",
    "daysOffRemove", "daysOffNone", "daysOffStale", "daysOffRun", "daysOffWhy_who", "daysOffWhy_dates", "daysOffWhy_order",
    "daysOffWhy_tooMany", "daysOffWhy_range", "daysOffWhy_note", "daysOffSaving", "daysOffSaveFailed", "daysOffSavedSing",
    "daysOffSavedPlur", "daysOffRemoved"];
  const blanks = {};
  for (const lang of ["en", "es", "fr"]) {
    const t = read(`website/js/i18n/${lang}.mjs`);
    for (const k of keys) {
      const m = new RegExp(`\\b${k}:'((?:[^'\\\\]|\\\\.)+)'`).exec(t);
      assert.ok(m, `${lang} ${k}`);
      const n = (m[1].match(/%s/g) || []).length;
      if (lang === "en") blanks[k] = n; else assert.equal(n, blanks[k], `${lang} ${k} blanks`);
    }
  }
  // Every reason the form can give has its words.
  for (const why of ["who", "dates", "order", "tooMany", "range", "note"]) assert.ok(keys.includes("daysOffWhy_" + why));
});

// ------------------------------------------------------------------- r129

test("r129: not applied, a closed table, three guarded functions", () => {
  assert.match(SQL, /^-- NOT APPLIED\./m);
  assert.match(SQL, /^begin;$/m);
  assert.match(SQL, /^commit;$/m);
  assert.match(SQL, /create table if not exists public\.crew_days_off \(/);
  assert.match(SQL, /primary key \(company_id, employee_sync_id, day\)/);
  assert.match(SQL, /references public\.companies\(id\) on delete cascade/);
  assert.match(SQL, /alter table public\.crew_days_off enable row level security;/);
  assert.match(SQL, /revoke all on public\.crew_days_off from public, anon, authenticated;/);
  const fns = ["crew_days_off_between(date, date)", "set_crew_days_off(text, date, date, text)", "clear_crew_days_off(text, date, date)"];
  for (const f of fns) {
    const name = f.slice(0, f.indexOf("("));
    const body = SQL.slice(SQL.indexOf(`create or replace function public.${name}(`), SQL.indexOf("$fn$;", SQL.indexOf(`create or replace function public.${name}(`)));
    assert.match(body, /security definer\nset search_path to 'public'/, name);
    assert.match(body, /has_permission\('SCHEDULE_AND_ASSIGN'\)/, `${name}: schedulers`);
    assert.match(body, /is_my_shift\((o\.employee_sync_id|p_employee)\)/, `${name}: or their own`);
    assert.match(body, /company_is_suspended\(\)/, `${name}: a suspended company cannot`);
    assert.match(body, /current_company_id\(\)/, `${name}: this company only`);
    const sig = f.replace(/[()]/g, (c) => "\\" + c);
    assert.match(SQL, new RegExp(`revoke execute on function public\\.${sig} from public, anon;`));
    assert.match(SQL, new RegExp(`grant  execute on function public\\.${sig} to authenticated;`));
  }
  const set = SQL.slice(SQL.indexOf("function public.set_crew_days_off("), SQL.indexOf("function public.clear_crew_days_off("));
  assert.match(set, /e\.company_id = co and e\.sync_id::text = p_employee and e\.deleted_at is null/, "only a person of this company");
  assert.match(set, /on conflict \(company_id, employee_sync_id, day\)\n\s*do update set note = coalesce\(excluded\.note, crew_days_off\.note\)/, "marking again keeps one row");
  const clear = SQL.slice(SQL.indexOf("function public.clear_crew_days_off("));
  assert.match(clear, /where o\.company_id = co and o\.employee_sync_id = p_employee and o\.day between p_from and p_to;/);
  // The page asks with the argument names r129 declares.
  for (const a of ["p_from", "p_to", "p_employee", "p_note"]) assert.match(PANEL, new RegExp(`${a}:`));
});
