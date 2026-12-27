// a763: your own approved shift keeps the hours it was paid on.
//
// guard_time_entry_write_permission let "mine" move the clock of its own shift
// without looking at approved_at, so one REST PATCH stretched an approved
// shift and it stayed approved (payroll pays what is approved). r132 refuses
// that for the person the shift belongs to; the office's correction sheet says
// it in a sentence first (ownApprovedClockChange). Neither ran on Postgres or in
// a browser here: the page rule is lifted out of dashboard.html and run, the
// SQL is read for the rule's shape.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pageWithTable } from "./a27-pricelist-lib.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SRC = pageWithTable(readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8"));
const SQL = readFileSync(new URL("../supabase_r132_own_approved_shift_keeps_its_hours.sql", import.meta.url), "utf8");

function lift(name) {
  const at = SRC.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `dashboard.html no longer defines ${name}()`);
  let i = SRC.indexOf("{", at), depth = 0, end = -1;
  for (; i < SRC.length; i++) {
    if (SRC[i] === "{") depth++;
    else if (SRC[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  return SRC.slice(at, end);
}

const { ownApprovedClockChange } = new Function(
  [lift("blankWorkerId"), lift("ownApprovedClockChange"), "return { ownApprovedClockChange };"].join("\n"))();

const ME = "uid-me";
const ROSTER = [
  { sync_id: "e-me", name: "Me", profile_id: ME },
  { sync_id: "e-ann", name: "Ann", profile_id: "uid-ann" },
  { sync_id: "e-bo", name: "Bo" },              // crew_roster shape: no profile_id
];
const SHIFT = {
  id: 1, employee_sync_id: "e-me", approved_at: "2026-12-20T18:00:00Z",
  started_at: "2026-12-20T14:00:00+00:00", ended_at: "2026-12-20T22:00:00+00:00", break_minutes: 30,
};
const samePatch = { started_at: "2026-12-20T14:00:00.000Z", ended_at: "2026-12-20T22:00:00.000Z", correction_reason: "x" };

test("my own approved shift: moving the finish, the start or the break is refused", () => {
  assert.equal(ownApprovedClockChange(SHIFT, { ...samePatch, ended_at: "2026-12-20T23:00:00.000Z" }, ROSTER, ME), true);
  assert.equal(ownApprovedClockChange(SHIFT, { ...samePatch, started_at: "2026-12-20T13:00:00.000Z" }, ROSTER, ME), true);
  assert.equal(ownApprovedClockChange(SHIFT, { ...samePatch, break_minutes: 0 }, ROSTER, ME), true);
  assert.equal(ownApprovedClockChange({ ...SHIFT, break_minutes: null }, { ...samePatch, break_minutes: 0 }, ROSTER, ME), true);
});

test("the same moments in another spelling, or the same break, are not a change", () => {
  assert.equal(ownApprovedClockChange(SHIFT, samePatch, ROSTER, ME), false);
  assert.equal(ownApprovedClockChange(SHIFT, { ...samePatch, break_minutes: 30 }, ROSTER, ME), false);
});

test("somebody else's shift, a shift not approved, or a roster that cannot tell: the sheet goes on (the server decides)", () => {
  const later = { ...samePatch, ended_at: "2026-12-20T23:00:00.000Z" };
  assert.equal(ownApprovedClockChange({ ...SHIFT, employee_sync_id: "e-ann" }, later, ROSTER, ME), false);
  assert.equal(ownApprovedClockChange({ ...SHIFT, approved_at: null }, later, ROSTER, ME), false);
  assert.equal(ownApprovedClockChange({ ...SHIFT, employee_sync_id: "e-bo" }, later, ROSTER, ME), false);
  assert.equal(ownApprovedClockChange(SHIFT, later, ROSTER, null), false);
  assert.equal(ownApprovedClockChange(SHIFT, later, [], ME), false);
});

test("saveFixTime asks before it writes, with its own sentence in en/es/fr", () => {
  const body = lift("saveFixTime");
  const ask = body.indexOf("ownApprovedClockChange(t, patch, employees, profile && profile.id)");
  assert.ok(ask > 0, "saveFixTime does not ask ownApprovedClockChange");
  assert.ok(ask > body.indexOf("patch.break_minutes = breakMin"), "asked before the break is in the patch");
  assert.ok(ask < body.indexOf(".from('time_entries')"), "asked after the write");
  assert.match(body, /tr\('fixTimeOwnApprovedErr'\)/);
  for (const [name, dict] of [["en", en], ["es", es], ["fr", fr]]) {
    const words = dict.fixTimeOwnApprovedErr;
    assert.ok(typeof words === "string" && words.length > 20, `${name} has no fixTimeOwnApprovedErr`);
  }
});

test("r132 is marked NOT APPLIED and adds its own trigger without replacing the write guard", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.doesNotMatch(SQL, /create or replace function public\.guard_time_entry_write_permission/);
  assert.match(SQL, /create trigger time_entry_own_approved_clock_stays\s+before update on public\.time_entries/);
  assert.match(SQL, /drop trigger if exists time_entry_own_approved_clock_stays/);
});

test("r132's rule: approved and finished, the clock moved, a signed-in caller, the STORED worker is mine -> 42501", () => {
  const fn = SQL.slice(SQL.indexOf("create or replace function public.guard_own_approved_shift_clock"), SQL.indexOf("comment on function"));
  assert.match(fn, /old\.approved_at is null or old\.ended_at is null then\s+return new/);
  for (const c of ["started_at", "ended_at", "break_minutes", "break_started_at", "break_ended_at"]) {
    assert.match(fn, new RegExp(`new\\.${c}\\s+is not distinct from old\\.${c}`), `${c} not compared`);
  }
  assert.match(fn, /auth\.uid\(\) is null then\s+return new/);
  assert.match(fn, /is_my_shift\(old\.employee_sync_id::text\)/);
  assert.doesNotMatch(fn, /is_my_shift\(new\./);
  assert.match(fn, /errcode = '42501'/);
  // Not current_user: correct_time_entry is SECURITY DEFINER and must be caught too.
  assert.doesNotMatch(fn, /current_user/);
  // Its refusal says the same as the office's sheet.
  assert.ok(fn.includes(en.fixTimeOwnApprovedErr), "the SQL's sentence and the page's differ");
});
