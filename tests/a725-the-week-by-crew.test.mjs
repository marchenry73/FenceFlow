// a725: the office schedule's week "By crew" (plan item A7, owner's list of
// 21 Dec, item 3).
//
// The week grid answers "what is on Tuesday". Planning asks the other way
// round: who is free on Tuesday, and is anybody booked on two jobs at once.
// js/lib/cal-crew.mjs turns the week the calendar already worked out into one
// row per person; dashboard.html draws it with the week's own .day cells, so a
// chip opens, drags and drops through renderCal's existing handlers.
//
// Pure functions run here; the page's drawing runs in a vm with stand-ins.
// Nothing touches a network or a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { crewWeek, clashCount, offBookedCount, NOBODY } from "../website/js/lib/cal-crew.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const region = (from, to) => {
  const i = DASH.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = DASH.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return DASH.slice(i, j);
};

const ann = { sync_id: "E1", name: "Ann" };
const bob = { sync_id: "E2", name: "bob" };
const cy = { sync_id: "E3", name: "Cy" };
const gone = { sync_id: "E9", name: "Zed", is_active: false };
const job = (id, crew) => ({ id, crew });
const crewOf = (j) => j.crew;
const week = (...days) => Array.from({ length: 7 }, (_, i) => days[i] || []);

test("every active person gets a row, booked or free, by name; nobody's row first", () => {
  const j1 = job(1, [bob]), j2 = job(2, []);
  const rows = crewWeek(week([{ j: j1, cont: false }], [{ j: j2, cont: false }]), crewOf, [cy, bob, ann]);
  assert.deepEqual(rows.map((r) => r.id), [NOBODY, "E1", "E2", "E3"]);
  assert.equal(rows[0].person, null);
  assert.deepEqual(rows[0].days[1].map((e) => e.j.id), [2]);
  assert.deepEqual(rows.find((r) => r.id === "E1").days.flat(), [], "Ann is free: an empty row says so");
  assert.equal(rows.find((r) => r.id === "E2").jobs, 1);
  assert.equal(rows.find((r) => r.id === "E1").jobs, 0);
});

test("no nobody row when every job has somebody", () => {
  const rows = crewWeek(week([{ j: job(1, [ann]), cont: false }]), crewOf, [ann]);
  assert.deepEqual(rows.map((r) => r.id), ["E1"]);
});

test("a job with two people is in both rows; someone not on the active list still gets a row, last", () => {
  const j = job(7, [gone, ann, ann]);
  const rows = crewWeek(week([], [], [{ j, cont: false }]), crewOf, [ann, bob]);
  assert.deepEqual(rows.map((r) => r.id), ["E1", "E2", "E9"]);
  assert.deepEqual(rows[0].days[2].map((e) => e.j.id), [7], "named twice on the job, drawn once");
  assert.equal(rows[2].person.name, "Zed");
  assert.deepEqual(rows[2].days[2].map((e) => e.j.id), [7], "the job is drawn where it is, not dropped");
});

test("two different jobs on one day for one person is a clash; one job over several days is not", () => {
  const a = job(1, [ann]), b = job(2, [ann]), c = job(3, [bob]);
  const rows = crewWeek(week(
    [{ j: a, cont: false }],
    [{ j: a, cont: true }, { j: b, cont: false }],
    [{ j: a, cont: true }],
    [{ j: c, cont: false }, { j: job(4, []), cont: false }, { j: job(5, []), cont: false }]
  ), crewOf, [ann, bob]);
  const annRow = rows.find((r) => r.id === "E1");
  assert.deepEqual(annRow.clash, [false, true, false, false, false, false, false]);
  assert.equal(annRow.jobs, 2, "jobs are counted once each, whatever their days");
  assert.ok(rows.find((r) => r.id === NOBODY).clash[3], "the nobody row has two jobs on Wednesday...");
  assert.equal(clashCount(rows), 1, "...but nobody is not a person booked twice");
});

test("review, 22 Dec: a declined job keeps its chip but is no booking, so it makes no clash", () => {
  // Was: every dated job that was not cancelled counted. A quote the customer
  // turned down keeps its tentative day, and the person's real job that day
  // was framed red and counted as "booked on two jobs".
  const real = job(1, [ann]), declined = { ...job(2, [ann]), status: "DECLINED" }, other = job(3, [ann]);
  const holds = (j) => j.status !== "DECLINED";
  const days = week([{ j: real, cont: false }, { j: declined, cont: false }],
    [{ j: real, cont: true }, { j: declined, cont: true }, { j: other, cont: false }]);
  const rows = crewWeek(days, crewOf, [ann], holds);
  assert.deepEqual(rows[0].days[0].map((e) => e.j.id), [1, 2], "still drawn in her row");
  assert.deepEqual(rows[0].clash.slice(0, 2), [false, true], "Sunday: one real job; Monday: two real jobs");
  assert.equal(clashCount(rows), 1);
  assert.equal(rows[0].jobs, 3);
  // Without the rule (older callers) nothing changes.
  assert.deepEqual(crewWeek(days, crewOf, [ann])[0].clash.slice(0, 2), [true, true]);
});

test("missing days and empty crew lists do not throw", () => {
  assert.deepEqual(crewWeek(null, crewOf, null), []);
  assert.deepEqual(crewWeek([[{ j: job(1, null), cont: false }]], crewOf, []).map((r) => r.id), [NOBODY]);
});

// --------------------------------------------------------------- the page

const CREW_FN = region("function calCrewHtml(", "\n/** Phone month");

function drawCrew({ people, jobs, today }) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const ctx = {
    crewWeek, clashCount, offBookedCount, CAL_NOBODY: NOBODY, esc,
    tr: (k, n) => (n === undefined ? `[${k}]` : `[${k}:${n}]`),
    employees: people, crewRoster: [], assignableWorkers: (e) => e.filter((p) => p.is_active !== false),
    stageOf: () => "Scheduled", CAL_STAGE: { Scheduled: "var(--x)" }, stageLabel: (s) => s, askedToCancel: () => false,
  };
  vm.createContext(ctx);
  vm.runInContext(CREW_FN, ctx);
  const weekFrom = new Date(2026, 11, 20);           // a Sunday
  const key = (dt) => dt.getFullYear() + "-" + dt.getMonth() + "-" + dt.getDate();
  const byDay = new Map();
  for (const [dayOffset, entry] of jobs) {
    const dt = new Date(2026, 11, 20 + dayOffset);
    (byDay.get(key(dt)) || byDay.set(key(dt), []).get(key(dt))).push(entry);
  }
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return ctx.calCrewHtml(weekFrom, byDay, key, (j) => j.crew, today, DOW);
}

test("the page draws a name cell then seven dated day cells per person, clashes marked", () => {
  const a = { id: 11, customer_name: "Smith <b>", crew: [ann] };
  const b = { id: 12, customer_name: "Jones", crew: [ann] };
  const { html, clashes } = drawCrew({
    people: [ann, bob], jobs: [[1, { j: a, cont: false }], [1, { j: b, cont: false }], [2, { j: a, cont: true }]],
    today: new Date(2026, 11, 21),
  });
  assert.equal(clashes, 1);
  assert.equal((html.match(/class="crewname/g) || []).length, 2, "Ann and Bob, no nobody row");
  assert.equal((html.match(/class="day/g) || []).length, 14, "seven day cells a person");
  assert.match(html, /<div class="day today has-ev clash" data-date="2026-12-21">/);
  assert.match(html, /\[calCrewClash\]/);
  assert.match(html, /Smith &lt;b&gt;/, "names are escaped");
  assert.doesNotMatch(html, /Smith <b>/);
  assert.match(html, /data-id="11" draggable="true"/, "the start day can be dragged");
  assert.match(html, /<div class="ev cont" data-id="11" style=/, "a continuation cannot");
  assert.match(html, /\[calCrewJobsPlur:2\]/);
  assert.match(html, /\[calCrewJobsSing:0\]|\[calCrewJobsPlur:0\]/);
  assert.match(html, /data-date="2026-12-26"/, "Saturday is drawn");
});

test("review, 22 Dec: the page gives the crew grid the declined rule", () => {
  const a = { id: 11, customer_name: "Smith", crew: [ann] };
  const no = { id: 12, customer_name: "Jones", crew: [ann], status: "DECLINED" };
  const { html, clashes } = drawCrew({
    people: [ann], jobs: [[1, { j: a, cont: false }], [1, { j: no, cont: false }]], today: new Date(2026, 11, 22),
  });
  assert.equal(clashes, 0, "a real job beside a declined one is not a double booking");
  assert.doesNotMatch(html, /class="day[^"]* clash"/);
  assert.match(html, /data-id="12"/, "the declined job is still drawn");
});

test("with nobody on the crew the page says where to add people", () => {
  const { html, clashes } = drawCrew({ people: [], jobs: [], today: new Date(2026, 11, 21) });
  assert.equal(clashes, 0);
  assert.match(html, /\[calCrewNone\]/);
});

test("renderCal: by crew only in the week, only once the crew was read, and remembered", () => {
  const cal = region("function renderCal(){", "// Drag-and-drop rescheduling.");
  assert.match(cal, /const crewKnown = crewAccessReady && hasPerm\('SCHEDULE_AND_ASSIGN'\);/);
  assert.match(cal, /const byCrew = week && calByCrew && crewKnown;/);
  assert.match(cal, /crewToggle\.style\.display = week && crewKnown \? '' : 'none';/);
  assert.match(cal, /\$\('cal'\)\.className = week \? \(byCrew \? 'cal week crew' : 'cal week'\) : 'cal';/);
  assert.match(DASH, /localStorage\.getItem\('ff-cal-crew'\) === '1'/);
  const toggle = region("$('calCrewToggle').addEventListener('click'", "$('calPrev')");
  assert.match(toggle, /calByCrew = !calByCrew;/);
  assert.match(toggle, /localStorage\.setItem\('ff-cal-crew'/);
  assert.match(toggle, /renderCal\(\);/);
  assert.match(DASH, /id="calCrewToggle" data-t="calCrewBtn" aria-pressed="false" style="display:none"/);
  assert.match(DASH, /import \{ crewWeek, clashCount, NOBODY as CAL_NOBODY \} from '\.\/js\/lib\/cal-crew\.mjs';/);
  // The drop still reads the cell's date: crew cells carry it like the week's.
  assert.match(DASH, /document\.querySelectorAll\('\.cal \.day'\)\.forEach\(dayEl=>\{/);
});

test("the crew view's styles use theme tokens, and phone chips are 44px targets", () => {
  const css = DASH.split("\n").filter((l) => /\.crew|crewname|clashnote|cal-crew-note|crewnone/.test(l) && /\{/.test(l));
  assert.ok(css.length >= 8, "the crew rules are there");
  for (const line of css) assert.doesNotMatch(line, /#[0-9a-fA-F]{3,8}\b/, `raw colour in: ${line.trim()}`);
  assert.match(DASH, /#cal\.week\.crew \.ev\{[^}]*min-height:44px/);
  assert.match(DASH, /#cal\.week\.crew \.crewname\{position:sticky;left:0/);
});

test("every word of the view is in English, Spanish and French", () => {
  const keys = ["calCrewBtn", "calDayBtn", "calCrewPerson", "calCrewNobody", "calCrewJobsSing", "calCrewJobsPlur",
    "calCrewClash", "calCrewNone", "calCrewNote", "calCrewClashSing", "calCrewClashPlur"];
  for (const lang of ["en", "es", "fr"]) {
    const t = read(`website/js/i18n/${lang}.mjs`);
    for (const k of keys) assert.match(t, new RegExp(`\\b${k}:'[^']+'`), `${lang} ${k}`);
  }
});
