// A197 -- the $200 minimum job charge must survive the IMPORT path, not just
// the office's own job save.
//
// Run with:  node --test tests/a197-import-carries-the-job-floor.test.mjs
//
// MARCH'S DECISION, 6 November 2026: "do both for the $200" -- a $200 floor
// under the LABOUR and a $200 floor under the JOB TOTAL.
// supabase_r66_both_minimum_floors.sql records it, the phone declares both at
// 200.0 (SettingsStore.kt defaultMinimumJobCharge / defaultMinimumLaborCharge),
// and the office's own job save already wrote 200.
//
// THE BUG. The customer/job import built its own `base` row and defaulted
// minimum_job_charge to 0, with a comment still giving the PRE-r66 reason
// ("the floor is on LABOUR"). That row is copied onto EVERY imported job, and
// the engine prices from the job's own copy -- so a company that arrived with
// work already on the books got no job floor on any of it, which is exactly
// the inversion r66 was written to end.
//
// THIS CHANGES MONEY on jobs imported from here on: a job whose lines come to
// less than $200 is now priced at $200. It does not touch a single job already
// in the database -- the default only fills a blank at insert time.
//
// The default is not just read as text here: numOr() is lifted out of the page
// and RUN against the extracted literal, because the bug the whole numOr
// comment exists to prevent is a default quietly overriding a typed 0.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const src = read("website/dashboard.html");

function region(from, to) {
  const i = src.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return src.slice(i, j);
}

/* Comments stripped before the must-not-contain assertions, so a check cannot
   pass by matching the explanation written beside the fix. */
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");

// The office's own new-job save, and the import that copies a row onto every
// job it brings in.
const SAVE = region("async function wizSaveWho(){", "calibration_pixels_per_foot: 20,");
const IMPORT = region("const base={", "referral_source:REFERRAL_IMPORTED");

// RE-AIMED 29 Dec 2026 (a783): both paths take the floor from the company's
// STORED settings (min_job_charge / min_labor_charge) and no longer from the
// Settings tab's boxes; the default behind a blank is what this file is about,
// and it is read from the same place in the same shape.
const floorIn = (where, field) => {
  const m = stripComments(where).match(
    new RegExp(`${field}\\s*:\\s*numOr\\(settingOr\\(stored, '${field.replace("minimum_", "min_")}', ''\\),\\s*([0-9.]+)\\)`));
  return m ? Number(m[1]) : null;
};

// ================================================= the two paths must agree ===

test("the import defaults the job floor to the same figure the job save does", () => {
  const save = floorIn(SAVE, "minimum_job_charge");
  const imp = floorIn(IMPORT, "minimum_job_charge");
  assert.ok(save !== null, "the job save no longer defaults minimum_job_charge through numOr");
  assert.ok(imp !== null, "the import no longer defaults minimum_job_charge through numOr");
  assert.equal(imp, save,
    `the import defaults the job floor to ${imp} and the job save to ${save} -- an imported job is priced by a different rule than one typed in`);
});

test("that figure is the decided $200, on both paths", () => {
  assert.equal(floorIn(SAVE, "minimum_job_charge"), 200, "the job save's job floor moved off $200");
  assert.equal(floorIn(IMPORT, "minimum_job_charge"), 200,
    "the import's job floor is not $200 -- this is the r66 decision, 'do both for the $200'");
});

test("the labour floor is $200 on both paths too, and was not disturbed", () => {
  assert.equal(floorIn(SAVE, "minimum_labor_charge"), 200, "the job save's labour floor moved");
  assert.equal(floorIn(IMPORT, "minimum_labor_charge"), 200, "the import's labour floor moved");
});

test("the office agrees with the phone, which is the other half of r66", () => {
  const store = read("app/src/main/java/com/fenceestimator/app/data/SettingsStore.kt");
  const phone = (store.match(/val defaultMinimumJobCharge:\s*Double\s*=\s*([0-9.]+)/) || [])[1];
  assert.ok(phone, "SettingsStore.kt no longer declares defaultMinimumJobCharge");
  assert.equal(Number(phone), floorIn(IMPORT, "minimum_job_charge"),
    `the phone's default job floor is ${phone} and the office import's is ${floorIn(IMPORT, "minimum_job_charge")}; a job's floor would depend on which screen created it`);
});

// ============================================================= behaviour ====

/** numOr(), lifted out of the page. */
function numOr() {
  const m = src.match(/const numOr = \(v, dflt\) => \{[\s\S]*?\n\};/);
  assert.ok(m, "numOr is not in the page in the shape this test can run");
  return new Function(`${m[0]} return numOr;`)();
}

test("run for real: a blank field takes $200, and a TYPED 0 still beats it", () => {
  const run = numOr();
  const dflt = floorIn(IMPORT, "minimum_job_charge");
  const vectors = [
    ["blank field -- the import's own case", "", 200],
    ["whitespace only", "   ", 200],
    ["text in the box", "abc", 200],
    ["a typed 0 is an answer, not an absence", "0", 0],
    ["a typed 0 with spaces", " 0 ", 0],
    ["a typed floor of its own", "350", 350],
    ["a typed floor below the default", "150", 150],
  ];
  for (const [name, typed, want] of vectors) {
    assert.equal(run(typed, dflt), want, `${name}: numOr(${JSON.stringify(typed)}, ${dflt})`);
  }
  // Planted failure: the OLD default must give a different answer on the one
  // vector that is the bug. A check that passed under either default would be
  // no check at all.
  assert.notEqual(run("", 0), run("", dflt),
    "the old default of 0 and the new one give the same answer for a blank field, so nothing changed");
  assert.equal(run("", 0), 0, "sanity: the old default really was zero for a blank field");
});

test("a floored job and an unfloored one really do price differently", () => {
  // The engine's own last step, in both engines:
  //   grandTotal = roundToCents(max(afterDiscount, minimumJobCharge))
  const grand = (afterDiscount, floor) => Math.round(Math.max(afterDiscount, floor) * 100) / 100;
  const floor = floorIn(IMPORT, "minimum_job_charge");
  assert.equal(grand(150, floor), 200,
    "a $150 imported job is no longer lifted to the $200 floor");
  assert.equal(grand(150, 0), 150,
    "sanity: with the old import default the same job stayed at $150 -- that is the money this changes");
  assert.equal(grand(4000, floor), 4000, "the floor must not touch a job above it");
});

// =============================================== the reason written beside it ===

test("the import no longer gives the pre-r66 reason", () => {
  // Comments are deliberately NOT stripped here: this assertion is about the
  // comment itself, which is the half of the bug a reader acts on next.
  const before = IMPORT;
  assert.doesNotMatch(before, /the\s+floor\s+is\s+on\s+LABOUR/i,
    "the import still says the floor is on labour only, which is the rule r66 replaced on 6 Nov 2026");
  assert.match(before, /r66|BOTH|both floors/i,
    "nothing beside the import's default records the current rule, so the next reader has no reason to keep it at 200");
});

test("the job save's comment does not claim the job floor is zero either", () => {
  assert.doesNotMatch(SAVE, /defaultMinimumJobCharge\s*\n?\s*(?:\/\/\s*)?0\.0/,
    "the job save still cites the phone's job floor as 0.0; it is 200.0");
  assert.doesNotMatch(SAVE, /THE FLOOR IS ON LABOUR, NOT ON THE JOB/,
    "the job save still carries the pre-r66 heading over code that writes 200");
});
