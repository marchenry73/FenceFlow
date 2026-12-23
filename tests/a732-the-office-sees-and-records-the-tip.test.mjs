// a732: the office sees, and may record, the tip.
//
// The phone has had a tip box on the job's money screen (jobs.tip_amount) and
// a "Tips" row in its report for months; the office read the column nowhere.
// A tip told to the office by phone could only be written down on a handset,
// and whoever does the books never saw one.
//
// tip_amount is a money column (job_money_columns, pinned in a175):
// hold_money_columns() puts it back for a caller without RECORD_MONEY and
// answers 200. So the box is locked for them and never sent, the shape of the
// payment status box beside it.
//
// js/lib/job-tip.mjs runs as it is; the page's wiring is read as text. Nothing
// touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mayEditTip, tipBoxValue, tipPatchOf, TIP_MAX } from "../website/js/lib/job-tip.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};

test("only an editor with RECORD_MONEY may change the tip", () => {
  const perms = (...p) => (k) => p.includes(k);
  assert.equal(mayEditTip({ canEdit: true, hasPerm: perms("RECORD_MONEY") }), true);
  assert.equal(mayEditTip({ canEdit: true, hasPerm: perms("SEE_MONEY", "REQUEST_PAYMENT") }), false);
  assert.equal(mayEditTip({ canEdit: false, hasPerm: perms("RECORD_MONEY") }), false);
  assert.equal(mayEditTip({ canEdit: true }), false);
});

test("the box shows the stored tip, and nothing for none", () => {
  assert.equal(tipBoxValue(0), "");
  assert.equal(tipBoxValue(null), "");
  assert.equal(tipBoxValue(undefined), "");
  assert.equal(tipBoxValue(-5), "");
  assert.equal(tipBoxValue("abc"), "");
  assert.equal(tipBoxValue(40), "40");
  assert.equal(tipBoxValue(12.5), "12.5");
  // A double the phone stored with float dust shows as cents.
  assert.equal(tipBoxValue(19.999999999), "20");
});

test("a box left as it was filled is not sent", () => {
  assert.deepEqual(tipPatchOf("40", "40"), { skip: true });
  assert.deepEqual(tipPatchOf("", ""), { skip: true });
  assert.deepEqual(tipPatchOf(" 40 ", "40"), { skip: true });
});

test("a typed tip is sent to the cent; an emptied box is no tip", () => {
  assert.deepEqual(tipPatchOf("25", ""), { value: 25 });
  assert.deepEqual(tipPatchOf("25.555", ""), { value: 25.56 });
  assert.deepEqual(tipPatchOf("", "40"), { value: 0 });
  assert.deepEqual(tipPatchOf("0", "40"), { value: 0 });
  assert.deepEqual(tipPatchOf(String(TIP_MAX), ""), { value: TIP_MAX });
});

test("a minus, a word or an impossible figure is refused, never written", () => {
  assert.deepEqual(tipPatchOf("-10", ""), { problem: "jobTipNotANumber" });
  assert.deepEqual(tipPatchOf("ten", ""), { problem: "jobTipNotANumber" });
  assert.deepEqual(tipPatchOf("Infinity", ""), { problem: "jobTipNotANumber" });
  assert.deepEqual(tipPatchOf(String(TIP_MAX + 1), ""), { problem: "jobTipTooBig" });
});

test("the office reads tip_amount with the jobs", () => {
  const cols = fnBody("const JOB_COLUMNS = [", "];");
  assert.match(cols, /'tip_amount'/, "the job list never carries the tip, so the box would always read empty");
  // The column is on production (supabase/dev/fingerprint-prod.txt), so the
  // select cannot fail for it.
  assert.match(read("supabase/dev/fingerprint-prod.txt"), /^COLUMN jobs\.tip_amount /m);
});

test("the box is in the Payment panel, labelled, with its note", () => {
  const panel = fnBody('<div class="panel" id="panelPayment">', 'id="payRecForm"');
  assert.match(panel, /<label data-t="jobLabelTip" for="j_tip_amount">/);
  assert.match(panel, /<input id="j_tip_amount" type="number" min="0" step="0\.01" inputmode="decimal">/);
  assert.match(panel, /data-t="jobTipNote"/);
});

test("showJob fills the box, notes what it was filled with, and locks it without RECORD_MONEY", () => {
  const body = fnBody("const payStatusLocked =", "sel.onchange = renderJobCrewAccess;");
  assert.match(body, /const tipLocked = !mayEditTip\(\{ canEdit: canEdit\(\), hasPerm \}\);/);
  assert.match(body, /tipEl\.value = tipEl\.filledWith = tipBoxValue\(openJob\.tip_amount\);/,
    "without filledWith every Save would send the tip, and a phone's newer tip would be overwritten");
  assert.match(body, /tipEl\.disabled = tipLocked;/);
  assert.match(body, /tipEl\.title = tipLocked \? tr\('jobTipNeedsPerm'\) : '';/);
});

test("Save sends the tip only when unlocked and edited, and refuses a bad one before writing", () => {
  const save = fnBody("async function saveJob(){", "async function changedMeanwhile(){");
  const at = save.indexOf("const tipEl = $('j_tip_amount');");
  assert.ok(at > 0, "saveJob no longer reads the tip");
  const block = save.slice(at, at + 800);
  assert.match(block, /if \(tipEl && !tipEl\.disabled && tipEl\.validity\?\.badInput\) return msg\('jobMsg', tr\('jobTipNotANumber'\), 'err'\);/,
    "letters in the number box read as empty, and would save 'no tip' over the real one");
  assert.match(block, /if \(tipEl && !tipEl\.disabled && tipEl\.filledWith !== undefined/,
    "a locked box is sent (hold_money_columns() would put it back and the office would say Saved), " +
    "or a box showJob never filled writes 0 over the phone's tip");
  assert.match(block, /tipPatchOf\(tipEl\.value, tipEl\.filledWith\)/);
  assert.match(block, /if \(t\.problem\) return msg\('jobMsg', tr\(t\.problem\), 'err'\);/);
  assert.match(block, /if \(!t\.skip\) patch\.tip_amount = t\.value;/);
  // Before anything is written.
  assert.ok(at < save.indexOf("db.from('jobs').update(patch)"), "the tip is read after the write");
  assert.ok(at < save.indexOf("if (!Object.keys(patch).length)"),
    "a tip-only edit would read as nothing to save");
});

test("a tip changed elsewhere meanwhile is compared as a number, and an unsaved tip counts as an edit", () => {
  const clash = fnBody("async function changedMeanwhile(){", "/* The date is set");
  assert.match(clash, /J_NUM\.includes\(k\) \|\| k === 'tip_amount'/,
    "20 from the database and 20 typed here would read as somebody else's change");
  const values = fnBody("function jobSheetValues(){", "function jobSheetEdited(){");
  assert.match(values, /'tip_amount'/, "closing the sheet with a typed tip would lose it without a word");
});

test("the lock's reason follows a language change", () => {
  const relabel = fnBody("function relabelJobLeadPicker(){", "/* ---------- money taken by hand");
  assert.match(relabel, /if \(tipEl && tipEl\.disabled\) tipEl\.title = tr\('jobTipNeedsPerm'\);/);
});

test("every word is in English, Spanish and French", async () => {
  const KEYS = ["jobLabelTip", "jobTipNote", "jobTipNeedsPerm", "jobTipNotANumber", "jobTipTooBig"];
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    for (const k of KEYS) {
      const m = src.match(new RegExp("\\b" + k + ":'([^']+)'"));
      assert.ok(m && m[1].trim().length > 5, `${lang} has no ${k}`);
    }
  }
  // Not the English words copied into the other two.
  const en = read("website/js/i18n/en.mjs").match(/jobLabelTip:'([^']+)'/)[1];
  for (const lang of ["es", "fr"]) {
    assert.notEqual(read(`website/js/i18n/${lang}.mjs`).match(/jobLabelTip:'([^']+)'/)[1], en);
  }
});
