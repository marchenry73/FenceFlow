// a827: "Print this week" on the office schedule.
//
// One sheet for the shop wall or a crew without the app. What can go wrong: a
// job missing or on the wrong day, a job nobody agreed to looking like work,
// money or a customer's phone number where anybody can read it.
//
// The module runs here; the page's own wiring runs with stand-ins for its rows.
// No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { weekSheetDays, weekSheetHtml } from "../website/js/lib/week-sheet.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SRC = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const grab = (name) => {
  const start = SRC.indexOf("function " + name + "(");
  assert.ok(start >= 0, name);
  return SRC.slice(start, SRC.indexOf("\n}", start) + 2);
};
const t = (key, ...args) => { assert.ok(en[key], key); let i = 0; return en[key].replace(/%s/g, () => String(args[i++])); };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Sunday 3 to Saturday 9 January 2027.
const WEEK = ["03", "04", "05", "06", "07", "08", "09"].map((x) => "2027-01-" + x);
const job = (id, over = {}) => ({ id, sync_id: "J" + id, customer_name: "Customer " + id, address: id + " Oak St", status: "ACCEPTED",
  scheduled_date: "2027-01-05T13:00:00Z", estimated_duration_hours: 8, locate_ticket_no: "T1", ...over });
const ask = (over = {}) => ({ dayOf: (s) => String(s || "").slice(0, 10), crewOf: () => [], offOn: () => [], asked: () => false, ...over });
const on = (days, day) => days.find((d) => d.day === day)?.jobs.map((x) => x.j.id);

test("a job is on every site day it takes, also one that began the week before", () => {
  const days = weekSheetDays(WEEK, [job(1, { estimated_duration_hours: 20 }), job(2, { scheduled_date: "2027-01-01", estimated_duration_hours: 24 }),
    job(3, { scheduled_date: "2027-01-12" }), job(4, { scheduled_date: null })], ask());
  assert.deepEqual(on(days, "2027-01-05"), [1]);
  assert.deepEqual(on(days, "2027-01-07"), [1]);
  assert.deepEqual(on(days, "2027-01-08"), []);
  // Friday, Saturday, Monday: Sunday is skipped.
  assert.deepEqual(on(days, "2027-01-04"), [2]);
  const last = days.find((d) => d.day === "2027-01-04").jobs[0];
  assert.deepEqual([last.nth, last.of], [3, 3]);
  assert.deepEqual(days.map((d) => d.day), WEEK.slice(1, 6), "an empty weekend is left out, a free weekday is not");
  assert.deepEqual(weekSheetDays(WEEK, [job(1, { scheduled_date: "2027-01-09" })], ask()).at(-1).day, "2027-01-09");
});

test("cancelled and turned down jobs are not on it; what is not ready says so", () => {
  const warn = (over, a) => weekSheetDays(WEEK, [job(1, over)], ask(a)).find((d) => d.day === "2027-01-05").jobs.map((x) => x.warn.map((w) => w.filter(Boolean).join(" ")));
  assert.deepEqual(warn({ cancelled_at: "x" }), []);
  assert.deepEqual(warn({ status: "DECLINED" }), []);
  assert.deepEqual(warn({}), [[]], "control: ready");
  assert.deepEqual(warn({ status: "SENT" }), [["weekNotAgreed"]]);
  assert.deepEqual(warn({ status: "SENT", signed_at: "x" }), [[]]);
  assert.deepEqual(warn({ reapproval_required_at: "x", blocked_at: "x" }), [["weekNotAgreed", "weekOnHold"]]);
  assert.deepEqual(warn({}, { asked: () => true }), [["weekCancelAsked"]]);
  assert.deepEqual(warn({ locate_ticket_no: " " }), [["weekNoLocate"]]);
  assert.deepEqual(warn({ locate_ticket_no: "", locate_not_required: true }), [[]]);
  assert.deepEqual(warn({ locate_dig_after: "2027-01-06" }), [["weekDigAfter 2027-01-06"]]);
  assert.deepEqual(warn({ locate_dig_after: "2027-01-05", locate_expires_at: "2027-01-06" }), [[]]);
  // The day itself too: expired from its first minute, as the office's alert and the phone have it.
  for (const over of ["2027-01-04", "2027-01-05"]) assert.deepEqual(warn({ locate_expires_at: over }), [["weekLocateOver " + over]]);
  assert.deepEqual(warn({ status: "COMPLETED", locate_ticket_no: "" }), [["weekDone"]]);
});

const sheet = (jobs, a, over = {}) => weekSheetHtml({ lang: "en", company: { name: "Acme" }, title: "Jan 3 – Jan 9", printedOn: "1/1/2027",
  days: weekSheetDays(WEEK, jobs, ask(a)), ...over },
  { t, esc, dayName: (d) => "day " + d, sides: () => [{ what: "Wood · Cedar", feet: "80 ft", gates: "1 gate" }] });

test("the sheet names the job, the place, the fence and who goes, and nothing private", () => {
  const html = sheet([job(1, { estimated_duration_hours: 16, phone: "555-0199", email: "pat@example.test", contract_total: 6400, notes: "gate code 1234" }),
    job(2, { status: "SENT" })], { crewOf: (j) => (j.id === 1 ? [{ name: "Sam" }, { name: "Lee" }] : []), offOn: (d) => (d === "2027-01-06" ? ["Ann"] : []) });
  for (const s of ["Customer 1", "1 Oak St", "Wood · Cedar · 80 ft · 1 gate", "Sam<br>Lee", "day 1 of 2", "day 2 of 2", "day 2027-01-05",
    "Nobody booked yet", "! Not approved yet", "Off: Ann", "Nothing booked", "Acme"]) assert.ok(html.includes(s), s);
  for (const s of ["555-0199", "example.test", "6400", "$", "1234", "No. "]) assert.ok(!html.includes(s), s);
  assert.ok(!html.includes(en.weekShort));
  assert.ok(sheet([job(1)], {}, { short: true }).includes(en.weekShort));
});

test("a crew that was not read leaves the column out, never 'nobody'", () => {
  const html = sheet([job(1)], { crewOf: null });
  assert.ok(!html.includes(en.calCrewNobody));
  assert.ok(!html.includes(`>${en.calCrewPerson}<`));
});

test("typed text cannot become markup", () => {
  const bad = '<img src=x onerror="alert(1)">';
  const html = sheet([job(1, { customer_name: bad, address: bad })], { crewOf: () => [{ name: bad }], offOn: () => [bad] }, { company: { name: bad }, title: bad });
  assert.doesNotMatch(html, /<img src=x/);
});

// ----------------------------------------------------------------- the page --
function press({ jobs = [job(1)], blocked = false, crew = true, warnings = [], rosterUnread = false, daysOffStale = false } = {}) {
  const seen = { said: [], printed: null, closed: false };
  const w = { document: { body: {} }, close: () => { seen.closed = true; } };
  const given = { weekSheetDays, weekSheetHtml, jobs, loadWarnings: warnings, calMonth: new Date(2027, 0, 6), LANG: "en", tr: t, esc,
    msg: (_id, text, kind) => seen.said.push([text, kind]), window: { open: () => (blocked ? null : w) }, dateLocale: () => "en-US",
    calWeekStart: (from) => { const d = new Date(from); d.setDate(d.getDate() - d.getDay()); return d; },
    localIso: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    localDayInput: (s) => String(s || "").slice(0, 10), crewAccessReady: crew, hasPerm: () => true, crewRosterUnread: rosterUnread, crewDaysOffStale: daysOffStale, jobAssignments: [], workerBySync: () => null,
    jobCrewList: () => [{ name: "Sam" }], crewDaysOffReady: true, crewDaysOffKeys: new Set(["E1|2027-01-06"]), isOff: (k, id, d) => k.has(id + "|" + d),
    assignableWorkers: () => [{ sync_id: "E1", name: "Ann" }], employees: [], crewRoster: [], askedToCancel: () => false,
    paperSides: () => [], paperDay: (s) => s, paperCompany: async () => ({ name: "Acme" }), showPaper: async (_w, html) => { seen.printed = html; } };
  const run = new Function(...Object.keys(given), `return async ${grab("printWeek")}`)(...Object.values(given));
  return run().then(() => seen);
}

test("the button prints the week on screen, with the crew and who is off", async () => {
  const seen = await press();
  for (const s of ["Customer 1", "Sam", "Off: Ann", "Jan 3", "Jan 9, 2027", "Tuesday, January 5"]) assert.ok(seen.printed.includes(s), s);
  const noCrew = await press({ crew: false });
  assert.ok(!noCrew.printed.includes("Sam") && !noCrew.printed.includes("Off: Ann"));
  assert.ok(!seen.printed.includes(en.weekShort), "control");
  for (const k of ["lwJobs", "lwRuns", "lwCrewOnJobs", "lwCancelAsks"]) assert.ok((await press({ warnings: [k] })).printed.includes(en.weekShort), k);
  // Names the office could not read must not read as "nobody booked".
  assert.ok((await press({ rosterUnread: true })).printed.includes(en.weekShort));
  assert.ok((await press({ daysOffStale: true })).printed.includes(en.weekShort));
});

test("an empty week and a blocked window are said, and nothing is printed", async () => {
  for (const [over, key] of [[{ jobs: [] }, "weekEmpty"], [{ jobs: [job(1, { cancelled_at: "x" })] }, "weekEmpty"], [{ blocked: true }, "paperBlocked"]]) {
    const seen = await press(over);
    assert.deepEqual([seen.printed, seen.said.at(-1)[0]], [null, en[key]]);
  }
  // Opened in the click itself, or the browser takes it for a pop-up.
  const fn = grab("printWeek");
  assert.ok(fn.indexOf("window.open(") < fn.indexOf("await "));
});

test("the button is there in the week only", () => {
  assert.match(SRC, /id="calPrint" data-t="calPrintBtn" style="display:none"/);
  assert.match(grab("renderCal"), /\$\('calPrint'\)/);
  assert.match(SRC, /\$\('calPrint'\)\.addEventListener\('click', printWeek\)/);
});

test("every word is there in Spanish and French", () => {
  const keys = Object.keys(en).filter((k) => /^week[A-Z]/.test(k)).concat("calPrintBtn");
  // Every word the sheet and its button ask for, and no other.
  const used = (readFileSync(new URL("../website/js/lib/week-sheet.mjs", import.meta.url), "utf8") + grab("printWeek")).match(/'week[A-Z]\w*'/g);
  assert.deepEqual([...new Set(used.map((k) => k.slice(1, -1)))].sort(), keys.filter((k) => k !== "calPrintBtn").sort());
  for (const k of keys) for (const [name, lang] of [["es", es], ["fr", fr]]) {
    assert.ok(lang[k], `${name} ${k}`);
    assert.equal((lang[k].match(/%s/g) || []).length, (en[k].match(/%s/g) || []).length, `${name} ${k}`);
  }
});
