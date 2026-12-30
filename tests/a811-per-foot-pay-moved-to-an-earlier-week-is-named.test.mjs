// a811: a per-foot credit that a807 moved to an earlier week is named in the
// week it used to be in.
//
// Until a807 a credit for somebody who never clocked on the job was dated by
// the job's last edit. Finished on Friday, a payment recorded on Monday, last
// week's payroll made that Monday: the credit was not in that file (it was
// dated Monday, for next week's). With a807 it is dated Friday, so next week's
// file does not have it either, and nobody is told. The export now names it in
// the edit's week, also when that week has nothing else to pay.
//
// The page's own click handler, lifted and run, as a803 and a807 do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { src, grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const HOOK = "$('exportPayroll').addEventListener('click',async ()=>{";
function handlerBody() {
  const at = src.indexOf(HOOK);
  assert.ok(at > 0, "the export handler is where this test expects it");
  const open = at + HOOK.length - 1;
  for (let i = open, depth = 0; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error("unbalanced braces");
}
const NAMES = ["payWeekRows", "weekStart", "localDayStr", "isPayableShift", "isPerFootShift", "shiftWhoName", "paidHoursOf",
  "hoursOf", "breakHoursOf", "breakRecorded", "perFootByWeek", "blankWorkerId", "shiftState", "overlapsAmong", "countPaidTwice",
  "jobBySync"];

const FAY = { sync_id: "fay", name: "Fay", pay_type: "PER_FOOT", per_foot_rate: 8 };
const DAN = { sync_id: "dan", name: "Dan", pay_type: "HOURLY", hourly_rate: 20 };
const RUNS = [{ job_sync_id: "j", manual_linear_feet: 100 }];
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const job = (over) => ({ sync_id: "j", customer_name: "Miller", status: "COMPLETED", assigned_employee_sync_id: "fay", ...over });
const danShift = (y, m, d) => ({ employee_sync_id: "dan", job_sync_id: "other", hourly_rate: 20,
  started_at: at(y, m, d, 8), ended_at: at(y, m, d, 16), approved_at: at(y, m, d, 20), break_minutes: 0 });

async function run({ jobs, times = [], from, to, credits = perFootCredits }) {
  const note = { textContent: "" }, files = [];
  const inRange = times.filter((t) => t.started_at >= from && t.started_at <= to);
  const scope = {
    tr: (k, ...a) => [k, ...a].join("|"), $: () => note, loadWarnings: [], perFootCredits: credits,
    downloadCsv: (name, header, rows) => files.push(rows),
    getOtSettings: async () => ({ ok: true, otAfter: 40, otMult: 1.5 }),
    shiftNeedsAWorker: () => false,
    payrollFiled: async () => null, payrollFiledNotes: () => ({ notes: [], covers: () => false, again: () => false }),   // before r145 (a814)
    window: { _repExport: { times: inRange, from: Date.parse(from), to: Date.parse(to) } },
    jobs, times, employees: [FAY, DAN], runs: RUNS,
  };
  const code = [grabConstLine("d"), grabConstLine("money"), ...NAMES.map((n) => grab(n)),
    "return async () => {" + handlerBody() + "};"].join("\n\n");
  await new Function(...Object.keys(scope), code)(...Object.values(scope))();
  return { note: note.textContent, rows: files[0] ?? null };
}
const fayPay = (r) => (r.rows || []).filter((x) => x[0] === "Fay").reduce((sum, x) => sum + Number(x[7]), 0);
// Sunday 13 to Saturday 19 Dec 2026, and the week after.
const FIRST = { from: at(2026, 12, 13, 0), to: at(2026, 12, 19, 23) };
const SECOND = { from: at(2026, 12, 20, 0), to: at(2026, 12, 26, 23) };
// Finished Friday 18 Dec with nobody on the clock; a payment recorded Monday 21 Dec.
const TOUCHED = [job({ completed_at: at(2026, 12, 18), updated_at: at(2026, 12, 21) })];
const NAMED = /payrollDatedByCompletion\|Fay, Miller, \$800\.00 \(2026-12-13\)/;

test("the week of the edit names the credit that used to be dated there", async () => {
  const second = await run({ jobs: TOUCHED, times: [danShift(2026, 12, 22)], ...SECOND });
  assert.equal(fayPay(second), 0, "paid in the week it was finished, not here");
  assert.match(second.note, NAMED);
});

test("also when that week has nothing else to pay: no file, and the sentence", async () => {
  const second = await run({ jobs: TOUCHED, ...SECOND });
  assert.equal(second.rows, null);
  assert.match(second.note, /^payrollNothing payrollDatedByCompletion\|/);
  assert.match(second.note, NAMED);
});

test("the week it was finished pays it and has nothing to say; so does a file holding both weeks", async () => {
  const first = await run({ jobs: TOUCHED, ...FIRST });
  assert.equal(fayPay(first), 800);
  assert.doesNotMatch(first.note, /payrollDatedByCompletion/);
  const both = await run({ jobs: TOUCHED, times: [danShift(2026, 12, 22)], from: FIRST.from, to: SECOND.to });
  assert.equal(fayPay(both), 800);
  assert.doesNotMatch(both.note, /payrollDatedByCompletion/);
});

test("not for ever: an old job edited more than four weeks on is not named", async () => {
  const old = [job({ completed_at: at(2026, 11, 6), updated_at: at(2026, 12, 21) })];
  const second = await run({ jobs: old, times: [danShift(2026, 12, 22)], ...SECOND });
  assert.doesNotMatch(second.note, /payrollDatedByCompletion/);
  assert.equal((await run({ jobs: old, ...SECOND })).note, "payrollNothing");
});

test("only a credit the old rule dated by the edit carries the old date", () => {
  const was = (jobs, shifts = []) => perFootCredits(jobs, shifts, [FAY], RUNS).map((c) => c.wasDatedAt);
  assert.deepEqual(was(TOUCHED), [at(2026, 12, 21)]);
  // Finished after the cutover: completion dated it before a807 too.
  assert.deepEqual(was([job({ completed_at: at(2027, 1, 5), updated_at: at(2027, 1, 12) })]), [undefined]);
  // Somebody who clocked on it was dated by the shift.
  const worked = { employee_sync_id: "fay", job_sync_id: "j", started_at: at(2026, 12, 17, 8), ended_at: at(2026, 12, 17, 16) };
  assert.deepEqual(was(TOUCHED, [worked]), [undefined]);
  // No finish day: still dated by the edit, which has its own sentence (a807).
  assert.deepEqual(was([job({ updated_at: at(2026, 12, 21) })]), [undefined]);
});

test("canary: a credit that does not carry its old date leaves the week silent", async () => {
  const asItWas = (...a) => perFootCredits(...a).map(({ wasDatedAt, ...c }) => c);
  const second = await run({ jobs: TOUCHED, times: [danShift(2026, 12, 22)], credits: asItWas, ...SECOND });
  assert.equal(fayPay(second), 0);
  assert.doesNotMatch(second.note, /payrollDatedByCompletion/);
  assert.equal((await run({ jobs: TOUCHED, credits: asItWas, ...SECOND })).note, "payrollNothing");
});

test("the sentence is in every language", () => {
  const said = [en, es, fr].map((t) => t.payrollDatedByCompletion);
  for (const s of said) assert.equal(String(s).split("%s").length, 2);
  assert.equal(new Set(said).size, 3);
});
