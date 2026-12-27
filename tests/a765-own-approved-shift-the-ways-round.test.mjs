// a765: the review of a763 / r132 ("your own approved shift keeps its hours").
//
// Three things were wrong with it the night it was written:
//  1. The office's sheet shows minutes and a phone's clock keeps seconds, and
//     the sheet sent both times back on every save. So ANY save on your own
//     approved shift (move it to the person who really worked it, a break
//     note) read as a change of hours and was refused, by the page and by
//     r132 alike; and every correction of anybody's shift cut the seconds off
//     both ends. a763's shift sat on :00 and could not see it.
//  2. With APPROVE_TIME the rule was three PATCHes from useless: un-approve
//     your own shift, move the clock, approve it again yourself (the base
//     table's approval guard has no own-shift test), or move the shift to a
//     colleague, correct it, move it back.
//  3. A company with one login (the owner does the field work) had nobody to
//     "ask another manager".
// Nothing here ran on Postgres or in a browser: the page's rules are lifted
// out of dashboard.html and run, the SQL is read for its shape.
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

const page = new Function([
  lift("blankWorkerId"), lift("forLocalInput"), lift("ownApprovedClockChange"), lift("ownApprovedWorkerMove"),
  lift("fixTimeClockPatch"), lift("fixTimeRefusalKey"),
  "return { forLocalInput, ownApprovedClockChange, ownApprovedWorkerMove, fixTimeClockPatch, fixTimeRefusalKey };"].join("\n"))();

const ME = "uid-me";
const ROSTER = [
  { sync_id: "e-me", name: "Me", profile_id: ME },
  { sync_id: "e-ann", name: "Ann", profile_id: "uid-ann" },
  { sync_id: "e-bo", name: "Bo" },
];
// As a phone stores it: seconds and milliseconds on both ends.
const SHIFT = {
  id: 1, employee_sync_id: "e-me", approved_at: "2026-12-20T23:00:00Z",
  started_at: "2026-12-20T14:03:27.412+00:00", ended_at: "2026-12-20T22:10:51.9+00:00", break_minutes: 30,
};
// The local wall-clock string a datetime-local box holds, an hour later.
const box = (iso, addMin = 0) => page.forLocalInput(new Date(new Date(iso).getTime() + addMin * 60000).toISOString());

test("boxes nobody touched send no time: the shift keeps its seconds", () => {
  const patch = page.fixTimeClockPatch(SHIFT, page.forLocalInput(SHIFT.started_at), page.forLocalInput(SHIFT.ended_at));
  assert.deepEqual(patch, {});
});

test("only the box that was changed is sent", () => {
  const later = box(SHIFT.ended_at, 60);
  const patch = page.fixTimeClockPatch(SHIFT, page.forLocalInput(SHIFT.started_at), later);
  assert.deepEqual(Object.keys(patch), ["ended_at"]);
  assert.equal(new Date(patch.ended_at).getTime(), new Date(later).getTime());
  const earlier = box(SHIFT.started_at, -30);
  assert.deepEqual(Object.keys(page.fixTimeClockPatch(SHIFT, earlier, page.forLocalInput(SHIFT.ended_at))), ["started_at"]);
  // A shift with no finish stored (never offered by the sheet, but never dropped either).
  assert.deepEqual(Object.keys(page.fixTimeClockPatch({ ...SHIFT, ended_at: null }, page.forLocalInput(SHIFT.started_at), later)), ["ended_at"]);
});

test("my own approved shift, times untouched: a reason, a worker or the same break is not a change of hours", () => {
  const untouched = page.fixTimeClockPatch(SHIFT, page.forLocalInput(SHIFT.started_at), page.forLocalInput(SHIFT.ended_at));
  assert.equal(page.ownApprovedClockChange(SHIFT, { ...untouched, correction_reason: "typo in the note" }, ROSTER, ME), false);
  assert.equal(page.ownApprovedClockChange(SHIFT, { ...untouched, correction_reason: "x", break_minutes: 30 }, ROSTER, ME), false);
  // and a real change still is one
  const moved = page.fixTimeClockPatch(SHIFT, page.forLocalInput(SHIFT.started_at), box(SHIFT.ended_at, 60));
  assert.equal(page.ownApprovedClockChange(SHIFT, { ...moved, correction_reason: "x" }, ROSTER, ME), true);
});

test("an approved shift is not moved from my name or onto it by me; anybody else's move goes on", () => {
  const move = (t, to) => page.ownApprovedWorkerMove(t, { correction_reason: "x", employee_sync_id: to }, ROSTER, ME);
  assert.equal(move(SHIFT, "e-ann"), true, "mine -> a colleague (the detour's first step)");
  assert.equal(move({ ...SHIFT, employee_sync_id: "e-ann" }, "e-me"), true, "a colleague's -> mine (its last step)");
  assert.equal(move({ ...SHIFT, employee_sync_id: "" }, "e-me"), true, "nobody's, approved -> mine");
  assert.equal(move({ ...SHIFT, employee_sync_id: "e-ann" }, "e-bo"), false, "between two other people");
  assert.equal(move({ ...SHIFT, approved_at: null }, "e-ann"), false, "not approved: nothing to protect");
  assert.equal(move(SHIFT, "e-me"), false, "the same person is no move");
  assert.equal(page.ownApprovedWorkerMove(SHIFT, { correction_reason: "x" }, ROSTER, ME), false, "no worker in the write");
  assert.equal(move(SHIFT, "e-ann") && page.ownApprovedWorkerMove(SHIFT, { employee_sync_id: "e-ann" }, ROSTER, null), false);
});

test("saveFixTime: the owner is not asked; everybody else is asked both questions before the write", () => {
  const body = lift("saveFixTime");
  assert.match(body, /\.\.\.fixTimeClockPatch\(t, startVal, endVal\)/);
  assert.doesNotMatch(body, /started_at:\s*start\.toISOString\(\)/, "the start box is sent back whether touched or not");
  const gate = body.indexOf("if (!(profile && profile.role === 'OWNER')) {");
  const clock = body.indexOf("ownApprovedClockChange(t, patch, employees, profile && profile.id)");
  const moveAt = body.indexOf("ownApprovedWorkerMove(t, patch, employees, profile && profile.id)");
  const write = body.indexOf(".from('time_entries')");
  assert.ok(gate > 0 && gate < clock && clock < moveAt && moveAt < write, "order: owner gate, clock, worker, write");
  assert.match(body, /tr\('fixTimeOwnApprovedMoveErr'\)/);
  for (const [name, dict] of [["en", en], ["es", es], ["fr", fr]]) {
    assert.ok(typeof dict.fixTimeOwnApprovedMoveErr === "string" && dict.fixTimeOwnApprovedMoveErr.length > 20, `${name} has no fixTimeOwnApprovedMoveErr`);
  }
  assert.notEqual(es.fixTimeOwnApprovedMoveErr, en.fixTimeOwnApprovedMoveErr);
  assert.notEqual(fr.fixTimeOwnApprovedMoveErr, en.fixTimeOwnApprovedMoveErr);
});

test("the server's refusal is said in the reader's language by its hint, any other error as it came", () => {
  assert.equal(page.fixTimeRefusalKey({ message: "x", hint: "own_approved_shift" }), "fixTimeOwnApprovedErr");
  assert.equal(page.fixTimeRefusalKey({ message: "x", hint: "own_approved_shift_worker" }), "fixTimeOwnApprovedMoveErr");
  for (const e of [null, {}, { message: "boom" }, { hint: "toString" }, { hint: "constructor" }]) {
    assert.equal(page.fixTimeRefusalKey(e), "", JSON.stringify(e));
  }
  assert.match(lift("saveFixTime"), /fixTimeRefusalKey\(error\) \? tr\(fixTimeRefusalKey\(error\)\) : error\.message/);
  // The hints the page knows are the hints the SQL raises, with the page's own English.
  assert.match(SQL, /hint = 'own_approved_shift'/);
  assert.match(SQL, /hint = 'own_approved_shift_worker'/);
  assert.ok(SQL.includes(`'${en.fixTimeOwnApprovedMoveErr}'`), "the SQL's sentence for a moved worker and the page's differ");
});

const fnOf = (name) => {
  const at = SQL.indexOf(`create or replace function public.${name}()`);
  assert.ok(at > 0, `r132 has no ${name}()`);
  return SQL.slice(at, SQL.indexOf("$fn$;", at));
};

test("r132: the owner is left alone by both triggers, read from profiles as definer", () => {
  for (const name of ["guard_own_approved_shift_clock", "guard_own_shift_sign_off"]) {
    const fn = fnOf(name);
    assert.match(fn, /security definer set search_path to 'public'/, `${name} reads profiles and must be definer`);
    assert.match(fn, /from public\.profiles p where p\.id = auth\.uid\(\) and p\.role::text = 'OWNER'\) then\s+return new/);
    assert.match(fn, /auth\.uid\(\) is null then\s+return new/);
    assert.doesNotMatch(fn, /current_user/);
    // The owner's pass comes before any refusal.
    assert.ok(fn.indexOf("'OWNER'") < fn.indexOf("raise exception"));
  }
});

test("r132: signing off your own shift with a plain UPDATE, or moving an approved one from or to yourself, is refused", () => {
  const fn = fnOf("guard_own_shift_sign_off");
  // Signing: approved_at SET (never its clearing: un-approving your own takes pay away, and stays allowed).
  assert.match(fn, /signing := new\.approved_at is not null\s+and new\.approved_at is distinct from old\.approved_at/);
  // Moving: only an approved, finished shift.
  assert.match(fn, /moving\s+:= old\.approved_at is not null and old\.ended_at is not null\s+and new\.employee_sync_id is distinct from old\.employee_sync_id/);
  assert.match(fn, /if not signing and not moving then\s+return new/);
  // Mine by the stored worker OR the new one: both ends of the detour.
  assert.match(fn, /is_my_shift\(old\.employee_sync_id::text\), false\)\s+or coalesce\(public\.is_my_shift\(new\.employee_sync_id::text\), false\)/);
  assert.match(fn, /hint = 'own_shift_sign_off'/);
  assert.equal((fn.match(/errcode = '42501'/g) || []).length, 2);
  assert.match(SQL, /drop trigger if exists time_entry_own_shift_sign_off on public\.time_entries;\s*create trigger time_entry_own_shift_sign_off\s+before update on public\.time_entries\s+for each row execute function public\.guard_own_shift_sign_off\(\)/);
  // Still one transaction, still NOT APPLIED, and the undo names both.
  assert.match(SQL, /NOT APPLIED/);
  assert.ok(SQL.indexOf("begin;") < SQL.indexOf("guard_own_shift_sign_off()\nreturns") && SQL.lastIndexOf("commit;") > SQL.lastIndexOf("create trigger"));
  assert.match(SQL, /--\s+drop function if exists public\.guard_own_shift_sign_off\(\);/);
});
