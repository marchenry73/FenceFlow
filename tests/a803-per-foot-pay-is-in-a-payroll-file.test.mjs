// a803: per-foot pay is in the payroll file, also in a week nobody clocked in.
//
// The office's file took its weeks from the approved shifts alone. A per-foot
// job finished in a week with no approved shift was in no file, and a crew paid
// by the foot that never clocks in got "nothing to pay". The phone's file
// (PayrollFile.build) goes by the weeks chosen and had it. Also: a credit is
// dated by the job's FIRST completion, so work after that week lands in a week
// whose file may be gone; the export now names those instead of leaving them out
// without a word.
//
// The page's own click handler, lifted and run. No browser, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { src, grab, grabConstLine, I18N_LANGS } from "./a27-pricelist-lib.mjs";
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
const shift = (who, y, m, d) => ({ employee_sync_id: who, job_sync_id: "j", hourly_rate: who === "dan" ? 20 : 0,
  started_at: at(y, m, d, 8), ended_at: at(y, m, d, 16), approved_at: at(y, m, d, 20), break_minutes: 0 });

async function run({ jobs, times = [], from, to }) {
  const note = { textContent: "" }, files = [];
  const inRange = times.filter((t) => t.started_at >= from && t.started_at <= to);
  const scope = {
    tr: (k, ...a) => [k, ...a].join("|"), $: () => note, loadWarnings: [], perFootCredits,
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
const JAN = { from: at(2027, 1, 1, 0), to: at(2027, 1, 31, 23) };

test("a per-foot job nobody clocked on is in the file", async () => {
  const r = await run({ jobs: [job({ completed_at: at(2027, 1, 12), updated_at: at(2027, 2, 20) })], ...JAN });
  assert.equal(r.rows?.length, 1, r.note);
  assert.deepEqual([r.rows[0][0], r.rows[0][1], r.rows[0][2], r.rows[0][7]], ["Fay", "2027-01-10", "PER_FOOT", "800.00"]);
});

test("marked done in a week with no shifts, while somebody else was paid in another week: both weeks are in it", async () => {
  const r = await run({ jobs: [job({ completed_at: at(2027, 1, 19) })], times: [shift("fay", 2027, 1, 14), shift("dan", 2027, 1, 14)], ...JAN });
  const pay = r.rows.filter((x) => x[0] === "Fay").map((x) => [x[1], x[7]]);
  assert.deepEqual(pay, [["2027-01-17", "800.00"], ["2027-01-10", "0.00"]]);
  assert.doesNotMatch(r.note, /payrollDatedEarlier/);
});

test("only the report's own dates open a week, and an empty period still says so", async () => {
  const r = await run({ jobs: [job({ completed_at: at(2027, 2, 9) })], ...JAN });
  assert.equal(r.rows, null);
  assert.equal(r.note, "payrollNothing");
});

test("worked on again after the week it was first marked finished: the file says who, which job, how much and which week", async () => {
  const jobs = [job({ completed_at: at(2027, 1, 12) })], times = [shift("fay", 2027, 1, 11), shift("fay", 2027, 2, 3)];
  const feb = await run({ jobs, times, from: at(2027, 2, 1, 0), to: at(2027, 2, 28, 23) });
  assert.match(feb.note, /payrollDatedEarlier\|Fay, Miller, \$800\.00 \(2027-01-10\)/);
  // The week it counts in is in this file: nothing to look for.
  const both = await run({ jobs, times, from: at(2027, 1, 1, 0), to: at(2027, 2, 28, 23) });
  assert.doesNotMatch(both.note, /payrollDatedEarlier/);
  assert.equal(both.rows.reduce((sum, x) => sum + Number(x[7]), 0), 800, "paid once");
});

test("the report hands the export its own dates, and the sentence is in every language", () => {
  assert.match(src, /window\._repExport\.from = repFrom\.getTime\(\);/);
  assert.match(src, /window\._repExport\.to = repTo\.getTime\(\);/);
  assert.deepEqual(I18N_LANGS, ["en", "es", "fr"]);
  const said = [en, es, fr].map((t) => t.payrollDatedEarlier);
  for (const s of said) assert.equal(String(s).split("%s").length, 2);
  assert.equal(new Set(said).size, 3);
});
