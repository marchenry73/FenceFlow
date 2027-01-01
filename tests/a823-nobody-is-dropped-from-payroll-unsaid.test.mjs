// a823: the payroll file dropped people without a word (review of 31 Dec).
//
// 1. Two per-foot people built a job and one was taken off the crew. The other
//    was paid for both halves, and the one who left got nothing.
// 2. The crew's pay could not be read: the file came out with no per-foot pay
//    and blank rates, and was noted down as made.
// 3. Approved hours on a job deleted since were in no file and on no screen.
// 4. "Early" on the report took whole weeks out of the file, and a shift not
//    approved yet in the file's first week was not counted as left out.
// 5. The Pay tab listed every per-foot credit ever earned whatever was picked.
// 6. Every card payment had the same QuickBooks reference.
//
// The page's own code, lifted and run with stand-ins. No browser, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { againstFiled, fileHeld } from "../website/js/lib/payroll-filed.mjs";
import { src, grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const HOOK = "$('exportPayroll').addEventListener('click',async ()=>{";
function bodyAfter(hook) {
  const at = src.indexOf(hook);
  assert.ok(at > 0, hook);
  const open = at + hook.length - 1;
  for (let i = open, depth = 0; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error("unbalanced braces");
}
const BLOCK = src.slice(src.indexOf("/* PAYROLL FILES ALREADY MADE (r145)"), src.indexOf("/* END PAYROLL FILES ALREADY MADE */"));
const NAMES = ["payWeekRows", "weekStart", "localDayStr", "isPayableShift", "isPerFootShift", "shiftWhoName", "paidHoursOf",
  "hoursOf", "breakHoursOf", "breakRecorded", "perFootByWeek", "blankWorkerId", "shiftState", "overlapsAmong", "countPaidTwice", "jobBySync"];

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const FAY = { sync_id: "fay", name: "Fay", pay_type: "PER_FOOT", per_foot_rate: 8 };
const GUS = { sync_id: "gus", name: "Gus", pay_type: "PER_FOOT", per_foot_rate: 8 };
const DAN = { sync_id: "dan", name: "Dan", pay_type: "HOURLY", hourly_rate: 20 };
const RUNS = [{ job_sync_id: "j", manual_linear_feet: 100 }];
const JOB = { sync_id: "j", customer_name: "Miller", status: "COMPLETED", completed_at: at(2027, 1, 12), assigned_employee_sync_id: "fay" };
const shift = (who, d, over) => ({ sync_id: who + d, employee_sync_id: who, job_sync_id: who === "dan" ? "other" : "j", hourly_rate: who === "dan" ? 20 : 0,
  started_at: at(2027, 1, d, 8), ended_at: at(2027, 1, d, 16), approved_at: at(2027, 1, d, 20), break_minutes: 0, ...over });
const crew = (here, gone = []) => Object.assign([...here], { gone });
const left = (e, day) => ({ ...e, deleted_at: at(2027, 1, day) });

async function run({ times = [], employees = crew([FAY, DAN]), jobs = [JOB], from = 10, to = 16, warnings = [], report = {} }) {
  const note = { textContent: "" }, files = [], noted = [];
  const range = { from: Date.parse(at(2027, 1, from, 0)), to: Date.parse(at(2027, 1, to, 23)) };
  const scope = {
    tr: (k, ...a) => [k, ...a].join("|"), $: () => note, loadWarnings: warnings, perFootCredits, againstFiled, fileHeld,
    db: { rpc: async (name, args) => { if (name === "note_payroll_file") noted.push(args); return { data: name === "payroll_filed" ? { weeks: [], shifts: [], credits: [] } : true }; } },
    fmtHrs: (v, n) => Number(v).toFixed(n), downloadCsv: (name, header, rows) => files.push(rows),
    getOtSettings: async () => ({ ok: true, otAfter: 40, otMult: 1.5 }), shiftNeedsAWorker: () => false,
    window: { _repExport: { times: times.filter((t) => Date.parse(t.started_at) >= range.from && Date.parse(t.started_at) <= range.to), ...range, ...report } },
    jobs, times, employees, runs: RUNS,
  };
  const code = [grabConstLine("d"), grabConstLine("money"), ...NAMES.map((n) => grab(n)), BLOCK, "return async () => {" + bodyAfter(HOOK) + "};"].join("\n\n");
  await new Function(...Object.keys(scope), code)(...Object.values(scope))();
  return { note: note.textContent, rows: files[0] ?? null, noted,
    pay: Object.fromEntries((files[0] ?? []).map((r) => [r[0], r[7]])) };
}

test("somebody taken off the crew is paid their half, and the other one only theirs", async () => {
  const times = [shift("fay", 11), shift("gus", 11)];
  const before = await run({ times, employees: crew([FAY, GUS]) });
  assert.deepEqual(before.pay, { Fay: "400.00", Gus: "400.00" }, "control");
  const after = await run({ times, employees: crew([FAY], [left(GUS, 14)]) });
  assert.deepEqual(after.pay, before.pay);
  assert.equal(after.rows.find((r) => r[0] === "Gus")[2], "PER_FOOT", "by name and by the foot, not hourly and 'no longer on the crew'");
});

test("a job nobody clocked on is theirs only when it was finished before they left", () => {
  const job = { ...JOB, assigned_employee_sync_id: "gus" };
  const paid = (day) => perFootCredits([job], [], crew([FAY], [left(GUS, day)]), RUNS).map((c) => [c.who, c.pay]);
  assert.deepEqual(paid(13), [["Gus", 800]]);
  assert.deepEqual(paid(11), [], "finished after they left: somebody else built it");
});

test("somebody taken off and added again is two records: asked about beside the file", async () => {
  const again = { ...GUS, sync_id: "gus2", name: "gus " };
  const times = [shift("fay", 11), shift("gus", 11), shift("gus2", 12)];
  const r = await run({ times, employees: crew([FAY, again], [left(GUS, 11)]) });
  assert.equal(r.pay.Fay, "266.67", "control: a third, not a half");
  assert.match(r.note, /payrollTwoRecords\|Gus, Miller(?!;)/);
  const quiet = await run({ times: times.slice(0, 2), employees: crew([FAY], [left(GUS, 14)]) });
  assert.doesNotMatch(quiet.note, /payrollTwoRecords/);
});

test("the page reads who was taken off, and holds the file back when it cannot read the crew's pay", async () => {
  assert.match(src, /pagedRows\(\(\) => db\.from\('employees'\)\.select\('\*'\)\.not\('deleted_at', 'is', null\)\)/);
  assert.match(src, /employees\.gone = goneCrew\.error \? \[\] : goneCrew\.data;/);
  assert.match(src, /reportLoadIssue\('lwCrewPay', payUnread \? \{ error: \{\} \} : readFailed\(e\) \? e : goneCrew\);/);
  const unread = await run({ times: [shift("dan", 11)], warnings: ["lwCrewPay"] });
  assert.deepEqual([unread.note, unread.rows, unread.noted], ["exportShort", null, []]);
  const hidden = await run({ times: [shift("dan", 11)], report: { payHidden: true } });
  assert.deepEqual([hidden.note, hidden.rows, hidden.noted], ["payrollPayHidden", null, []]);
});

test("approved hours on a deleted job are named, never paid by themselves", async () => {
  const off = [shift("dan", 12, { job_sync_id: "deleted" }), shift("dan", 13, { job_sync_id: "deleted" }),
    shift("dan", 14, { job_sync_id: "deleted", approved_at: null }), shift("fay", 12, { job_sync_id: "deleted" }), shift("dan", 19, { job_sync_id: "deleted" })];
  const r = await run({ times: [shift("dan", 11)], report: { offJobs: off } });
  assert.match(r.note, /payrollOffJobs\|Dan, 16\.00 h \(2027-01-10\)(?! *;)/);
  assert.equal(r.pay.Dan, "160.00");
  const alone = await run({ jobs: [], report: { offJobs: off } });
  assert.equal(alone.note, "payrollNothing payrollOffJobs|Dan, 16.00 h (2027-01-10)");
  // Which shifts those are: not a test job's, which is left out on purpose.
  const line = src.match(/const shiftsOffJobs = [\s\S]*?\n\};/)[0];
  const offJobs = new Function(line + " return shiftsOffJobs;")();
  assert.deepEqual(offJobs([{ job_sync_id: "a" }, { job_sync_id: "gone" }, { job_sync_id: "" }], [{ sync_id: "a" }]).map((t) => t.job_sync_id), ["gone", ""]);
  assert.equal(src.split("timesOffJobs = shiftsOffJobs(").length - 1, 2, "at the first load and when the older hours are read");
});

test("the hours picked on the report do not take a week out, and the count covers the file's weeks", async () => {
  const late = shift("dan", 11), waiting = shift("dan", 10, { approved_at: null });
  const r = await run({ times: [late, waiting], from: 11, report: { times: [], dayTimes: [late] } });
  assert.equal(r.pay.Dan, "160.00");
  assert.match(r.note, /payrollExcludedLine\|1/);
  assert.match(src, /window\._repExport\.dayTimes = times\.filter\(t => t\.ended_at && inPeriod\(t\.started_at\)\);/);
});

test("the Pay tab lists the per-foot pay of the person, the job and the weeks in view", () => {
  const credit = (who, d, jobSyncId = "j") => ({ who, empSyncId: who, jobSyncId, finishedAt: at(2027, 1, d), share: 100, pay: 800, rate: 8 });
  const all = [credit("Fay", 5), credit("Fay", 12), credit("Gus", 12), credit("Fay", 12, "k")];
  const shown = (timeFilter, from, to) => {
    let got;
    const scope = { $: () => ({ style: {} }), renderOtReadNote() {}, timesInWholeWeeks: () => [], isPayableShift: () => true,
      timeRangeBounds: () => ({ from: from ? Date.parse(at(2027, 1, from, 0)) : null, to: to ? Date.parse(at(2027, 1, to, 0)) : null }),
      timeFilter: { who: "", job: "", ...timeFilter }, perFootCredits: () => all, perFootByWeek: (c) => { got = c; }, payWeekRows: () => { throw new Error("enough"); },
      jobs: [], times: [], employees: [], runs: [] };
    assert.throws(() => new Function(...Object.keys(scope), grab("weekStart") + grab("renderPay") + "renderPay({});")(...Object.values(scope)), /enough/);
    return got.map((c) => all.indexOf(c));
  };
  assert.deepEqual(shown({}), [0, 1, 2, 3]);
  assert.deepEqual(shown({}, 10, 17), [1, 2, 3], "this week");
  assert.deepEqual(shown({}, 13, 15), [1, 2, 3], "a week the dates touch is whole, as the hours are");
  assert.deepEqual(shown({ who: "Gus" }), [2]);
  assert.deepEqual(shown({ job: "k" }), [3]);
});

test("QuickBooks: each card payment has its own reference", () => {
  const refNo = new Function("return " + src.match(/const refNo=(p=>[^\n]*);/)[1])();
  const refs = ["stripe-pi_3Qabcdefgh111111", "stripe-pi_3Qabcdefgh222222", "stripe-refund-re_3Qabcdefgh333333", "square-AbCdEfGh444444"].map((sync_id) => refNo({ sync_id }));
  assert.equal(new Set(refs).size, 4);
  refs.forEach((r) => assert.ok(r.length <= 21, "QuickBooks takes 21 characters"));
  assert.equal(refNo({ sync_id: "a0000000-0000-4000-8000-00000000000a" }), "a0000000", "recorded by hand: as it was");
});

test("extra work signed after 'Paid in full' is on the unpaid list again; a job marked paid by hand is not", () => {
  const orders = [{ job_sync_id: "j", additional_cost: 900, signed_at: at(2027, 1, 20) }];
  const owes = (over, mine = orders) => new Function("orders", "items", [...["stampMs", "owesExtraWork", "contractTotalOf", "billableTotalOf",
    "anchoredTotalOf", "anchorOrdersOf", "stillOwed", "balanceOf", "netPaid"].map((n) => grab(n)), "return owesExtraWork;"].join("\n"))(mine, [])(
    { sync_id: "j", payment_status: "PAID_IN_FULL", accepted_total: 5000, contract_total: 5000, quote_approved_at: at(2027, 1, 5), amount_paid: 5000, refunded_amount: 0, ...over });
  assert.equal(owes({}), true);
  assert.equal(owes({ amount_paid: 5900 }), false, "paid since");
  assert.equal(owes({}, []), false, "no extra work");
  assert.equal(owes({ amount_paid: 1000 }), false, "marked paid by hand, the cash not written down");
  assert.equal(owes({ cancelled_at: at(2027, 1, 21) }), false);
  assert.equal(owes({ accepted_total: null }), false);
  assert.match(src, /j\.status==='COMPLETED' && \(j\.payment_status!=='PAID_IN_FULL' \|\| owesExtraWork\(j\)\)\)\s*\.forEach\(j=>items\.push\([^\n]*attnUnpaidFinished/);
});

test("the new sentences are in all three languages", () => {
  for (const t of [en, es, fr]) {
    const table = t.en ?? t.es ?? t.fr ?? t;
    for (const k of ["payrollOffJobs", "payrollTwoRecords"]) assert.equal(table[k].split("%s").length, 2);
    for (const k of ["payrollPayHidden", "lwCrewPay"]) assert.ok(table[k]);
  }
});
