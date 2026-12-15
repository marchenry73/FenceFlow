// THE OFFICE ADDS A SHIFT NOBODY CLOCKED.
//
// Somebody's phone was dead all day: the office could correct a shift, but not
// add one, so those hours were paid by memory or not at all.
//
// Runs the page's own functions against a made-up crew. No network.
//   node --test tests/a666-the-office-adds-a-missed-shift.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const d = (s) => (s ? new Date(s) : null);
const FORM = { who: "E1", job: "J1", start: "2026-12-10T08:00", end: "2026-12-10T16:30", brk: "", reason: "Phone was dead" };
const NOW = new Date("2026-12-15T09:00");
const pure = load(["blankWorkerId", "missedShiftOf", "shiftInTheWay"], { d });
const problem = (change) => pure.missedShiftOf({ ...FORM, ...change }, NOW).problem?.[0];

test("a filled form is one whole shift: no rate, not signed off, no break nobody mentioned", () => {
  assert.deepEqual({ ...pure.missedShiftOf(FORM, NOW).row }, { employee_sync_id: "E1", job_sync_id: "J1",
    started_at: new Date("2026-12-10T08:00").toISOString(), ended_at: new Date("2026-12-10T16:30").toISOString(),
    correction_reason: "Phone was dead" });
  assert.equal(pure.missedShiftOf({ ...FORM, brk: "0" }, NOW).row.break_minutes, 0, "a typed zero is an answer");
  assert.equal(pure.missedShiftOf({ ...FORM, brk: "30" }, NOW).row.break_minutes, 30);
});

test("what is missing or cannot be right is refused, each with its own words", () => {
  assert.deepEqual([
    problem({ who: "" }), problem({ job: "" }), problem({ end: "" }), problem({ end: FORM.start }),
    problem({ end: "2026-12-11T16:30" }), problem({ start: "2026-12-15T07:00", end: "2026-12-15T15:00" }),
    problem({ brk: "-5" }), problem({ brk: "1.5" }), problem({ brk: "600" }), problem({ reason: "  x " }),
  ], ["fixTimeWorkerRequired", "addTimeJobRequired", "fixTimeTimesRequired", "fixTimeEndAfterStart", "fixTimeTooLong",
    "addTimeNotYet", "fixTimeBreakWhole", "fixTimeBreakWhole", "fixTimeBreakTooLong", "addTimeReasonRequired"]);
});

test("the same person at the same time is noticed; somebody else, a refused shift and back to back are not", () => {
  const { row } = pure.missedShiftOf(FORM, NOW);
  const s = (over) => ({ employee_sync_id: "E1", started_at: new Date("2026-12-10T12:00").toISOString(), ended_at: new Date("2026-12-10T18:00").toISOString(), ...over });
  const hit = (over) => !!pure.shiftInTheWay(row, [s(over)], NOW);
  assert.equal(hit({}), true);
  assert.equal(hit({ started_at: new Date("2026-12-09T22:00").toISOString(), ended_at: null }), true, "a clock left running");
  assert.equal(hit({ employee_sync_id: "E2" }), false);
  assert.equal(hit({ rejected_at: "2026-12-11T00:00:00Z" }), false);
  assert.equal(hit({ started_at: row.ended_at }), false);
});

/** Opens the sheet, fills it, presses Save once per entry of `answers`. */
async function run({ answers = [{ error: null }], times = [], yes = true, may = true, form = FORM } = {}) {
  const els = {}, wrote = [], msgs = [], asked = [];
  let reloads = 0;
  const $ = (id) => (els[id] ??= { value: "", innerHTML: "", disabled: false, style: {}, scrollIntoView() {} });
  const left = [...answers];
  const answer = () => { const a = left.shift(); if (a instanceof Error) throw a; return a; };
  const page = load(["blankWorkerId", "crewChoicesForShift", "missedShiftOf", "shiftInTheWay", "openAddTime", "closeAddTime", "saveAddTime"], {
    $, d, times, canCorrectTime: () => may, tr: (k, ...a) => [k, ...a].join("|"), esc: (s) => String(s).replace(/</g, "&lt;"),
    crypto: { randomUUID: () => "NEW-ID" }, profile: { company_id: "C1" }, dateLocale: () => "en-US",
    employees: [{ sync_id: "E1", name: "Ana <b>" }, { sync_id: "E9", name: "Gone", is_active: false }],
    jobs: [{ sync_id: "J1", customer_name: "Ruiz", address: "12 Oak" }, { sync_id: "J2" }],
    shiftWhoName: () => "Ana", plainError: (s) => s, msg: (id, text, kind) => { if (text) msgs.push([id, text, kind]); },
    ask: async (q) => { asked.push(q.body); return yes; }, loadAll: async () => { reloads++; },
    db: { from: (t) => ({
      insert: async (row) => { assert.equal(t, "time_entries"); wrote.push(["insert", row]); return answer(); },
      update: (row) => ({ eq: (a, b) => ({ eq: async (c, e) => { wrote.push(["update", row, { [a]: b, [c]: e }]); return answer(); } }) }),
    }) },
  });
  page.openAddTime();
  if (!may) { await page.saveAddTime(); return { els, wrote }; }
  $("addTimeWho").value = form.who; $("addTimeJob").value = form.job; $("addTimeStart").value = form.start;
  $("addTimeEnd").value = form.end; $("addTimeBreak").value = form.brk; $("addTimeReason").value = form.reason;
  while (left.length) { const n = left.length; await page.saveAddTime(); if (left.length === n) break; }
  return { els, wrote, msgs, asked, reloads, open: els.addTimeSheet.style.display !== "none" };
}

test("Save adds it to this company once, closes the sheet and says it waits for sign-off", async () => {
  const w = await run();
  assert.equal(w.wrote.length, 1);
  const [how, row] = w.wrote[0];
  assert.equal(how, "insert");
  assert.deepEqual([row.company_id, row.sync_id, row.employee_sync_id, row.job_sync_id], ["C1", "NEW-ID", "E1", "J1"]);
  for (const k of ["hourly_rate", "approved_at", "approved_by"]) assert.ok(!(k in row), k);
  assert.deepEqual(w.msgs, [["timeMsg", "addTimeSaved", "ok"]]);
  assert.equal(w.open, false);
  assert.equal(w.reloads, 1);
  assert.match(w.els.addTimeWho.innerHTML, /Ana &lt;b>/, "a typed name is escaped");
  assert.match(w.els.addTimeWho.innerHTML, /Gone — fixTimeWorkerOffCrew/, "somebody who has left can still be owed a shift");
});

test("a lost reply keeps the sheet open, and pressing again cannot add the hours twice", async () => {
  const w = await run({ answers: [new TypeError("Failed to fetch"), { error: { code: "23505", message: "duplicate" } }, { error: null }] });
  assert.deepEqual(w.msgs[0], ["addTimeMsg", "errNetwork", "err"]);
  assert.deepEqual(w.wrote.map((x) => x[0]), ["insert", "insert", "update"]);
  assert.equal(w.wrote[0][1].sync_id, w.wrote[1][1].sync_id);
  assert.deepEqual(w.wrote[2][2], { company_id: "C1", sync_id: "NEW-ID" });
  assert.equal(w.open, false);
});

test("a refusal from the server is shown and nothing typed is lost", async () => {
  const w = await run({ answers: [{ error: { code: "23514", message: "That crew member is not on this company." } }] });
  assert.deepEqual(w.msgs, [["addTimeMsg", "That crew member is not on this company.", "err"]]);
  assert.equal(w.open, true);
  assert.equal(w.els.addTimeReason.value, FORM.reason);
  assert.equal(w.els.addTimeSave.disabled, false);
});

test("hours that are already on the clock are asked about, and No writes nothing", async () => {
  const times = [{ sync_id: "T1", employee_sync_id: "E1", started_at: new Date("2026-12-10T09:00").toISOString(), ended_at: null }];
  const w = await run({ times, yes: false });
  assert.equal(w.asked.length, 1);
  assert.match(w.asked[0], /Ana.*addTimeNow/);
  assert.deepEqual(w.wrote, []);
  assert.equal(w.open, true);
  assert.equal((await run({ times, yes: true })).wrote.length, 1);
});

test("without permission to sign off hours there is no sheet and no write", async () => {
  const w = await run({ may: false });
  assert.deepEqual(w.wrote, []);
  assert.notEqual(w.els.addTimeSheet?.style.display, "block");
  assert.match(src, /addBtn\.style\.display = canCorrectTime\(\) \? '' : 'none'/);
});

test("the buttons are wired and the words are there in all three languages", () => {
  for (const [id, fn] of [["timeAddBtn", "openAddTime"], ["addTimeSave", "saveAddTime"], ["addTimeClose", "closeAddTime"], ["addTimeCancel", "closeAddTime"]]) {
    assert.ok(src.includes(`id="${id}"`), id);
    assert.ok(src.includes(`$('${id}').addEventListener('click', ${fn});`), id);
  }
  const TL = loadTL(), keys = Object.keys(TL.en).filter((k) => k.startsWith("addTime"));
  assert.ok(keys.length >= 12);
  for (const k of keys) for (const lang of ["es", "fr"]) {
    assert.ok(TL[lang][k], lang + " " + k);
    assert.notEqual(TL[lang][k], TL.en[k], lang + " " + k);
    assert.equal((TL[lang][k].match(/%s/g) || []).length, (TL.en[k].match(/%s/g) || []).length, lang + " " + k);
  }
});
