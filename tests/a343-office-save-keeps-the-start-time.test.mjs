// a343 -- AN OFFICE SAVE KEEPS A JOB'S START TIME, AND AN UNTOUCHED DATE IS NOT
// "NEWLY SCHEDULED".
//
//   node --test tests/a343-office-save-keeps-the-start-time.test.mjs
//
// WHY THIS EXISTS. saveJob and wizSaveSchedule wrote the date box back as
// 08:00 local on EVERY save. A job a phone set for 07:00 became 08:00 the first
// time anyone in the office changed its notes or price. Worse, the new value
// never equals the stored string, so saveJob's `becameScheduled` fired on every
// save of a scheduled job and offered to email the customer that the job had
// been scheduled -- when nothing about the date had changed.
//
// WHAT IT CHECKS.
//   1. scheduledDatePatch: same day -> undefined (not written); cleared -> null;
//      a new day keeps the stored hour and minute; a job with no stored time
//      gets 08:00; junk never throws.
//   2. The real saveJob: an untouched date leaves scheduled_date out of the
//      patch and asks nothing; a changed date keeps 07:00 and does ask.
//      PLANTED: the old line sends 08:00 for an untouched date and asks.
//   3. The wizard's save goes through the same helper.

process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const grab = (name) => {
  const start = src.search(new RegExp("(?:async )?function " + name + "\\("));
  if (start < 0) throw new Error("not found: " + name);
  let i = src.indexOf("{", src.indexOf(")", start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};
const helpers = grab("localDayInput") + "\n" + grab("scheduledDatePatch") + "\n";
const scheduledDatePatch = new Function(helpers + "return scheduledDatePatch;")();
// The phone fixture below means 07:00 only in New York; skip those tests where
// the runtime ignores TZ.
const inNY = new Date(2026, 11, 14).getTimezoneOffset() === 300;
const nySkip = { skip: !inNY && "runtime TZ not honoured here" };
const local = (y, m, d, h, min) => new Date(y, m - 1, d, h, min).toISOString();

test("scheduledDatePatch: unchanged, cleared, moved, new, junk", () => {
  const seven = local(2026, 12, 14, 7, 0);
  assert.equal(scheduledDatePatch("2026-12-14", seven), undefined, "same day is not written");
  // 7pm in New York is the next day in UTC: still the same local day.
  assert.equal(scheduledDatePatch("2026-12-14", local(2026, 12, 14, 19, 0)), undefined);
  assert.equal(scheduledDatePatch("", seven), null, "cleared");
  assert.equal(scheduledDatePatch("", null), undefined, "blank and already blank: nothing to write");
  assert.equal(scheduledDatePatch("2026-12-16", seven), local(2026, 12, 16, 7, 0), "moved, 07:00 kept");
  assert.equal(scheduledDatePatch("2026-12-16", local(2026, 12, 14, 13, 45)), local(2026, 12, 16, 13, 45));
  assert.equal(scheduledDatePatch("2026-12-16", null), local(2026, 12, 16, 8, 0), "first date: 08:00");
  assert.equal(scheduledDatePatch("2026-12-16", "garbage"), local(2026, 12, 16, 8, 0), "unreadable stored: 08:00");
  // Across the March DST change the wall-clock hour is what's kept.
  assert.equal(scheduledDatePatch("2027-03-15", local(2027, 3, 12, 7, 0)), local(2027, 3, 15, 7, 0));
  assert.equal(scheduledDatePatch("2026-02-30x", seven), undefined, "junk from the box never throws");
});

const fakeEl = (props = {}) => ({ value: "", disabled: false, title: "", ...props,
  classList: { remove() {}, add() {}, contains: () => false } });
const runSave = async ({ box, stored, body = grab("saveJob") }) => {
  const els = {
    j_scheduled_date: fakeEl({ value: box }), j_assigned_employee_id: fakeEl({ value: "E1" }),
    j_notes: fakeEl({ value: "gate code 4411" }), saveJob: fakeEl(), jobMsg: fakeEl(), jobOverlay: fakeEl(),
  };
  const sent = [], asked = [];
  const db = { from: () => ({ update: (p) => { sent.push(p); return { eq: () => ({ select: () =>
    Promise.resolve({ data: [{ id: 9, sync_id: "s-9", updated_at: "2026-12-11T10:00:00Z" }], error: null }) }) }; } }) };
  const saveJob = new Function(
    "$", "db", "tr", "msg", "savedNote", "loadAll", "showJob", "callPriceJob", "money", "officePricingErrorMessage",
    "num", "canEdit", "J_TEXT", "J_NUM", "J_SEL", "openJob",
    "offerToHideDeclined", "offerBalanceEmail", "offerScheduledEmail",
    helpers + body + "\nreturn saveJob;"
  )((id) => els[id] || (els[id] = fakeEl()), db, (k) => k, () => {}, () => {}, async () => {}, () => {},
    async () => ({ status: 200, body: {} }), String, () => "", Number, () => true, ["notes"], [], [],
    { id: 9, sync_id: "s-9", scheduled_date: stored, assigned_employee_sync_id: "E1" },
    async () => {}, async () => {}, async (iso) => { asked.push(iso); });
  await saveJob();
  assert.equal(sent.length, 1);
  return { patch: sent[0], asked };
};

// What a phone stores: Postgres's own format, not toISOString()'s.
const PHONE_SEVEN = "2026-12-14T12:00:00+00:00"; // 07:00 in New York

test("an untouched date is left out of the save, and the customer email isn't offered", nySkip, async () => {
  const { patch, asked } = await runSave({ box: "2026-12-14", stored: PHONE_SEVEN });
  assert.equal("scheduled_date" in patch, false);
  assert.equal(patch.notes, "gate code 4411", "the save still happened");
  assert.deepEqual(asked, []);
});

test("a changed date keeps the phone's 07:00 and offers the email", nySkip, async () => {
  const { patch, asked } = await runSave({ box: "2026-12-16", stored: PHONE_SEVEN });
  assert.equal(patch.scheduled_date, local(2026, 12, 16, 7, 0));
  assert.deepEqual(asked, [patch.scheduled_date]);
  const cleared = await runSave({ box: "", stored: PHONE_SEVEN });
  assert.equal(cleared.patch.scheduled_date, null, "clearing still unschedules");
  assert.deepEqual(cleared.asked, []);
});

test("PLANTED FAILURE: the old line rewrites 07:00 as 08:00 and offers the email on an untouched date", nySkip, async () => {
  const real = grab("saveJob");
  const old = real.replace(
    /const sd = scheduledDatePatch\(dateEl\.value, openJob\.scheduled_date\);\s*if \(sd !== undefined\) patch\.scheduled_date = sd;/,
    "const dt = dateEl.value; patch.scheduled_date = dt ? new Date(dt+'T08:00:00').toISOString() : null;");
  assert.notEqual(old, real, "the plant changed the function");
  const { patch, asked } = await runSave({ box: "2026-12-14", stored: PHONE_SEVEN, body: old });
  assert.equal(patch.scheduled_date, local(2026, 12, 14, 8, 0));
  assert.equal(asked.length, 1);
});

test("the wizard's Schedule step saves through the same helper", () => {
  const wiz = grab("wizSaveSchedule");
  assert.match(wiz, /const sd = scheduledDatePatch\(\$\('wz_sched_date'\)\.value, wiz\.job\.scheduled_date\);\s*if \(sd !== undefined\) patch\.scheduled_date = sd;/);
  assert.doesNotMatch(wiz, /T08:00:00/);
});
