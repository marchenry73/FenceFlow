// a807: a note typed on a finished job does not pay its per-foot crew again.
//
// A per-foot credit for somebody who never clocked on the job was dated by the
// job's updated_at until the 3 Jan 2027 cutover. Every later edit moved it into
// that week, and (a803) it opened that week's file by itself: finished and paid
// in December, a note typed on 15 Jan, and January's file paid it again. With no
// shift there is no old week worth keeping, so the completion dates it whenever
// the job has one. A job with neither (finished before r47) can still move: it
// no longer opens a week by itself, and the export names it when it is in one.
//
// The page's own click handler, lifted and run, as a803 does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { src, grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const LIB = readFileSync(new URL("../website/js/lib/pay.mjs", import.meta.url), "utf8");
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
// Dan, on another job: an ordinary week with somebody on the clock.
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
const DEC = { from: at(2026, 12, 1, 0), to: at(2026, 12, 31, 23) };
const JAN = { from: at(2027, 1, 1, 0), to: at(2027, 1, 31, 23) };
// Finished on 10 Dec with nobody on the clock; a note typed on it on 15 Jan.
const EDITED = [job({ completed_at: at(2026, 12, 10), updated_at: at(2027, 1, 15) })];
// Finished before the database kept the day (r47): only its last edit is known.
const NO_DAY = [job({ updated_at: at(2027, 1, 15) })];

test("finished in December, edited in January: December's file pays it, January's does not", async () => {
  const dec = await run({ jobs: EDITED, ...DEC });
  assert.equal(fayPay(dec), 800, dec.note);
  const jan = await run({ jobs: EDITED, ...JAN });
  assert.equal(jan.rows, null);
  assert.equal(jan.note, "payrollNothing");
});

test("nor when somebody else was on the clock in the week of the edit", async () => {
  const jan = await run({ jobs: EDITED, times: [danShift(2027, 1, 14)], ...JAN });
  assert.equal(fayPay(jan), 0);
  assert.equal(jan.rows.filter((x) => x[0] === "Dan").length, 1);
  assert.doesNotMatch(jan.note, /payrollDatedByEdit/);
});

test("the credit says what dated it", () => {
  const by = (jobs, shifts = []) => perFootCredits(jobs, shifts, [FAY], RUNS).map((c) => [c.datedBy, c.finishedAt]);
  assert.deepEqual(by(EDITED), [["completion", at(2026, 12, 10)]]);
  assert.deepEqual(by(NO_DAY), [["edit", at(2027, 1, 15)]]);
  const worked = { employee_sync_id: "fay", job_sync_id: "j", started_at: at(2026, 12, 8, 8), ended_at: at(2026, 12, 8, 16) };
  // Somebody who clocked on it keeps their last shift before the cutover (a762).
  assert.deepEqual(by(EDITED, [worked]), [["shift", at(2026, 12, 8, 16)]]);
});

test("a job with no finish day does not open a week by itself", async () => {
  const jan = await run({ jobs: NO_DAY, ...JAN });
  assert.equal(jan.rows, null);
  assert.equal(jan.note, "payrollNothing");
});

test("in a week somebody was paid it is still in the file, and the file says to check it", async () => {
  const jan = await run({ jobs: NO_DAY, times: [danShift(2027, 1, 14)], ...JAN });
  assert.equal(fayPay(jan), 800);
  assert.match(jan.note, /payrollDatedByEdit\|Fay, Miller, \$800\.00 \(2027-01-10\)/);
  // Another week of the same month: not in it, nothing to check.
  const other = await run({ jobs: NO_DAY, times: [danShift(2027, 1, 5)], ...JAN });
  assert.equal(fayPay(other), 0);
  assert.doesNotMatch(other.note, /payrollDatedByEdit/);
});

test("canary: the rule as it was pays the December job again in January", async () => {
  const before = LIB.replace("if (!lastShiftEnd) return completedAt ? 'completion' : 'edit';",
    "if (!lastShiftEnd) return done >= since ? 'completion' : 'edit';");
  assert.notEqual(before, LIB, "the dating rule is where this test expects it");
  const old = new Function(before.replace(/^export /gm, "") + "\nreturn perFootCredits;")();
  // As it was, a credit did not say what dated it either.
  const asItWas = (...a) => old(...a).map(({ datedBy, ...c }) => c);
  const jan = await run({ jobs: EDITED, credits: asItWas, ...JAN });
  assert.equal(fayPay(jan), 800);
});

test("the phone holds the same rule", () => {
  const kt = readFileSync(new URL("../app/src/main/java/com/fenceestimator/app/estimate/PayrollFile.kt", import.meta.url), "utf8");
  const rule = kt.slice(kt.indexOf("internal fun footEarnedAt("), kt.indexOf("private fun footCredits("));
  assert.match(rule, /lastShiftEnd == null -> completedAt \?: updatedAt/);
});

test("the sentence is in every language", () => {
  const said = [en, es, fr].map((t) => t.payrollDatedByEdit);
  for (const s of said) assert.equal(String(s).split("%s").length, 2);
  assert.equal(new Set(said).size, 3);
});
