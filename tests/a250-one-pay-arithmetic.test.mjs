/* THE PAY TAB AND THE PAYROLL FILE DO THE SAME ARITHMETIC.
 *
 * They did not. A previous fix made both surfaces select rows through one
 * predicate, isPayableShift(), and a195-pay-tab-pays-only-approved.test.mjs
 * pins that -- but it unified only the SELECTION. The export's own line,
 *
 *     byWho[key].pay += hoursOf(t) * (t.hourly_rate||0);
 *
 * differed from the Pay tab's `reg * rate + otHrs * rate * ot.otMult` in
 * three ways at once:
 *
 *   - no overtime premium, so a 54-hour week exported $62.50 short;
 *   - clock hours, not paid hours, so an unpaid break was paid for;
 *   - no per-foot pay at all. A PER_FOOT crew member legitimately has
 *     hourly_rate 0, so `hoursOf(t) * 0` put $0.00 in a column headed "Pay"
 *     for a 200 ft job at $8/ft.
 *
 * a195 was green the whole time, because what it checks is that both regions
 * name isPayableShift -- which they did, truthfully.
 *
 * This file does not read the page and agree with it. It LIFTS payWeekRows()
 * and the export's own click handler out of website/dashboard.html and RUNS
 * them, on one set of shifts, and compares the file's cells against the
 * screen's rows and against figures worked out by hand here. The last section
 * runs the pre-fix arithmetic to show these checks would have failed on it.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { src, grab, grabConstLine } from "./a27-pricelist-lib.mjs";

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log("  ok    " + name); pass++; }
  catch (e) { console.log("  FAIL  " + name + "\n        " + e.message); fail++; }
};
const near = (name, got, want) => t(name, () =>
  assert.ok(Math.abs(Number(got) - want) < 1e-9, "got " + got + ", wanted " + want));
/* An async body handed to t() would never be awaited: the assertions inside
   it would run after the summary line had already been printed, and a throw
   would be an unhandled rejection rather than a failure. Anything async goes
   through this one. */
const ta = async (name, fn) => {
  try { await fn(); console.log("  ok    " + name); pass++; }
  catch (e) { console.log("  FAIL  " + name + "\n        " + e.message); fail++; }
};

/* ---- the export's click handler, as the page writes it ------------------ */
const HOOK = "$('exportPayroll').addEventListener('click',async ()=>{";
function handlerBody(text = src) {
  const at = text.indexOf(HOOK);
  if (at < 0) throw new Error(
    "the payroll export handler is not on the page in the expected shape " +
    "(looked for: " + HOOK + ")");
  const open = at + HOOK.length - 1;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") { depth--; if (!depth) return text.slice(open + 1, i); }
  }
  throw new Error("unbalanced braces in the payroll export handler");
}

/* ---- a harness that runs both surfaces over the same shifts ------------- */
const NAMES = ["payWeekRows", "weekStart", "localDayStr", "isPayableShift",
               "isPerFootShift", "shiftWhoName", "paidHoursOf", "hoursOf",
               "breakHoursOf", "breakRecorded", "perFootByWeek",
               "blankWorkerId", "shiftState", "overlapsAmong", "countPaidTwice"];

function harness(opts) {
  const o = Object.assign({ ot: { ok: true, otAfter: 40, otMult: 1.5 } }, opts);
  const notes = { payrollNote: { textContent: "" } };
  const files = [];
  const scope = {
    // tr() returns the KEY, never the sentence. A check that compared the
    // English words would go green on a page whose Spanish said anything at
    // all, and this page ships three languages.
    tr: (k, ...a) => [k, ...a].join("|"),
    $: id => notes[id] || { textContent: "" },
    loadWarnings: o.loadWarnings || [],
    downloadCsv: (name, header, rows) => files.push({ name, header, rows }),
    getOtSettings: async () => o.ot,
    perFootCredits,
    shiftNeedsAWorker: () => { throw new Error("a fixture shift has no resolvable worker"); },
    payrollFiled: async () => null, payrollFiledNotes: () => ({ notes: [], covers: () => false, again: () => false }),   // before r145 (a814)
    window: { _repExport: { times: o.inWindow, short: o.short } },
    jobs: o.jobs, employees: o.employees, runs: o.runs, times: o.times,
  };
  const keys = Object.keys(scope);
  const code = [
    grabConstLine("d"),
    ...NAMES.map(n => grab(n)),
    "async function runExport(){" + handlerBody() + "}",
    "return { runExport, payWeekRows, weekStart, isPayableShift, perFootByWeek };",
  ].join("\n\n");
  const api = new Function(...keys, code)(...keys.map(k => scope[k]));
  return { ...api, notes, files, ot: o.ot, employees: o.employees,
           jobs: o.jobs, runs: o.runs, times: o.times };
}

/* ---- the fixture: one week, three ways of being paid -------------------- */
const iso = (y, m, day, h) => new Date(y, m, day, h, 0, 0).toISOString();
// Built off whatever Sunday the page's own weekStart() picks for 4 Nov 2026,
// so every shift below is in ONE week whichever day of the week that is.
const probe = harness({ inWindow: [], times: [], jobs: [], employees: [], runs: [] });
const SUN = probe.weekStart(iso(2026, 10, 4, 12));
const day = n => new Date(SUN.getFullYear(), SUN.getMonth(), SUN.getDate() + n);
const shift = (emp, n, hours, brk, rate, job) => {
  const s = day(n);
  return {
    employee_sync_id: emp, hourly_rate: rate, break_minutes: brk,
    started_at: new Date(s.getFullYear(), s.getMonth(), s.getDate(), 7).toISOString(),
    ended_at:   new Date(s.getFullYear(), s.getMonth(), s.getDate(), 7 + hours).toISOString(),
    approved_at: iso(2026, 10, 9, 9), job_sync_id: job || null,
  };
};

const EMPLOYEES = [
  { sync_id: "e1", name: "Luis", pay_type: "PER_FOOT", per_foot_rate: 8, hourly_rate: 0 },
  { sync_id: "e2", name: "Dana", pay_type: "HOURLY",   hourly_rate: 25 },
  { sync_id: "e3", name: "Sam",  pay_type: "HOURLY",   hourly_rate: 0 },
];
// Dana: six 9-hour days with a 30-minute unpaid break. 54 clock hours,
// 51 paid, so 40 regular and 11 at time and a half.
const DANA = [1, 2, 3, 4, 5, 6].map(n => shift("e2", n, 9, 30, 25));
const DANA_RIGHT = 40 * 25 + 11 * 25 * 1.5;     // 1412.50
const DANA_OLD   = 54 * 25;                      // 1350.00  (clock hours, no OT)
// Sam: worked, but nobody has put a rate on his card.
const SAM = [1, 2].map(n => shift("e3", n, 8, 0, 0));
// Luis: per-foot, one shift on a replacement job -- 200 ft in, 200 ft out.
const LUIS = [shift("e1", 2, 9, 0, 0, "j1")];
const JOB = { sync_id: "j1", status: "COMPLETED", calibration_pixels_per_foot: 20,
              assigned_employee_sync_id: "e1", updated_at: iso(2026, 10, 7, 18) };
const RUNS = [
  { job_sync_id: "j1", manual_linear_feet: 200, is_teardown: false },
  { job_sync_id: "j1", manual_linear_feet: 200, is_teardown: true },
];
const LUIS_RIGHT = 200 * 8;                      // 1600.00
const ALL = [...DANA, ...SAM, ...LUIS];

const run = async (over = {}) => {
  const h = harness(Object.assign({
    inWindow: ALL, times: ALL, jobs: [JOB], employees: EMPLOYEES, runs: RUNS,
  }, over));
  await h.runExport();
  return h;
};
const cell = (file, who, col) => {
  const i = file.header.indexOf(col);
  assert.ok(i >= 0, "no column headed " + col + " -- header is " + file.header.join(", "));
  const row = file.rows.find(r => r[0] === who);
  assert.ok(row, who + " has no row in the file");
  return row[i];
};

console.log("1. the hazard is real");
t("1a. the pre-fix line is gone from the page", () =>
  assert.ok(!src.includes("byWho[key].pay+=hoursOf(t)*(t.hourly_rate||0);"),
            "the export still multiplies clock hours by the hourly rate"));
t("1b. the Pay tab calls the shared arithmetic", () =>
  assert.match(grab("renderPay"), /payWeekRows\(/));
t("1c. the export calls it too", () =>
  assert.match(handlerBody(), /payWeekRows\(/));
t("1d. neither surface keeps its own copy of the gross formula", () => {
  const formula = /otHrs \* rate \* ot\.otMult/g;
  const hits = (src.match(formula) || []).length;
  assert.equal(hits, 1, "the gross formula appears " + hits + " times; one copy is the point");
});
// A date cell written with toISOString() is the wrong day east of UTC. Proved
// by running it there, in a child process, rather than asserted from here.
t("1e. CANARY: a UTC date slice really does misdate a local week", () => {
  const script = "const w=new Date(2026,10,1);" +
    "const loc=w.getFullYear()+'-'+String(w.getMonth()+1).padStart(2,'0')+'-'+String(w.getDate()).padStart(2,'0');" +
    "console.log(loc+' '+w.toISOString().slice(0,10));";
  const out = execFileSync(process.execPath, ["-e", script],
    { env: { ...process.env, TZ: "Asia/Tokyo" }, encoding: "utf8" }).trim().split(" ");
  assert.notEqual(out[0], out[1],
    "expected the local day and the UTC slice to disagree in Tokyo, got " + out.join(" "));
});

console.log("2. the file and the screen say the same thing");
const H = await run();
const F = H.files[0];
t("2a. one file, named payroll.csv", () => {
  assert.equal(H.files.length, 1);
  assert.equal(F.name, "payroll.csv");
});
const screen = H.payWeekRows(ALL.filter(s => H.isPayableShift(s)),
  H.perFootByWeek(perFootCredits([JOB], ALL, EMPLOYEES, RUNS)), H.ot);
const grossOf = who => screen.find(r => r.who === who).gross;
near("2b. Dana, on screen: 40h + 11h at 1.5x", grossOf("Dana"), DANA_RIGHT);
near("2c. Dana, in the file: the same figure", cell(F, "Dana", "Pay"), DANA_RIGHT);
near("2d. Dana's paid hours, not her clock hours", cell(F, "Dana", "Paid hours"), 51);
near("2e. ...and her overtime is stated", cell(F, "Dana", "Overtime hours"), 11);
t("2f. not the old clock-hours figure", () =>
  assert.notEqual(Number(cell(F, "Dana", "Pay")), DANA_OLD));
near("2g. Luis, on screen: 200 ft x $8", grossOf("Luis"), LUIS_RIGHT);
near("2h. Luis, in the file: the same $1,600", cell(F, "Luis", "Pay"), LUIS_RIGHT);
t("2i. not the $0.00 the file used to pay him", () =>
  assert.notEqual(cell(F, "Luis", "Pay"), "0.00"));
t("2j. and the file says which kind of pay that is", () => {
  assert.equal(cell(F, "Luis", "Pay type"), "PER_FOOT");
  assert.equal(cell(F, "Dana", "Pay type"), "HOURLY");
});
t("2k. every row's pay matches its own screen row", () => {
  for (const r of screen) {
    if (!r.rate) continue;
    assert.equal(cell(F, r.who, "Pay"), r.gross.toFixed(2), "disagreed about " + r.who);
  }
});

console.log("3. a missing rate is blank, not zero");
t("3a. Sam has a row at all", () => assert.ok(F.rows.some(r => r[0] === "Sam")));
near("3b. his hours are counted", cell(F, "Sam", "Paid hours"), 16);
t("3c. his rate cell is empty", () => assert.equal(cell(F, "Sam", "Rate"), ""));
t("3d. his pay cell is empty, not 0.00", () =>
  assert.equal(cell(F, "Sam", "Pay"), "",
    'a 0.00 reads as "earned nothing"; a blank reads as "no rate on file"'));
t("3e. and the note says so", () =>
  assert.match(H.notes.payrollNote.textContent, /payrollBlankRate/));

console.log("4. weeks are whole, and dated the local way");
// Only two of Dana's six shifts are inside the report window; the file must
// still pay her whole week, because overtime is a weekly threshold.
const C = await run({ inWindow: [DANA[0], DANA[1], ...LUIS] });
near("4a. a cut week is still exported whole", cell(C.files[0], "Dana", "Paid hours"), 51);
near("4b. ...so the overtime is right, not partial", cell(C.files[0], "Dana", "Pay"), DANA_RIGHT);
t("4c. the note says which Sunday the file starts from", () =>
  assert.match(C.notes.payrollNote.textContent, /payrollWholeWeeks\|/));
t("4d. the week cell is the local day", () => {
  const want = SUN.getFullYear() + "-" + String(SUN.getMonth() + 1).padStart(2, "0")
    + "-" + String(SUN.getDate()).padStart(2, "0");
  assert.equal(cell(F, "Dana", "Week beginning"), want);
});
t("4e. written with localDayStr, not a UTC slice", () => {
  const body = handlerBody();
  assert.match(body, /localDayStr\(r\.ws\)/);
  assert.ok(!/r\.ws\.toISOString\(\)\.slice\(0,\s*10\)/.test(body),
            "the date cell is cut out of a UTC string");
});

console.log("5. nothing is paid silently, and nothing poisons the import");
await ta("5a. no approved shifts at all: a sentence, no file", async () => {
  const E = harness({ inWindow: [], times: [], jobs: [], employees: EMPLOYEES, runs: [] });
  await E.runExport();
  assert.equal(E.files.length, 0);
  assert.match(E.notes.payrollNote.textContent, /payrollNothing/);
});
await ta("5a2. hours that did not all load: a sentence, no file", async () => {
  const E = harness({ inWindow: H.times, times: H.times, jobs: H.jobs, employees: EMPLOYEES, runs: H.runs, loadWarnings: ["lwOldTimes"] });
  await E.runExport();
  assert.equal(E.files.length, 0);
  assert.equal(E.notes.payrollNote.textContent, "exportShort");
});
await ta("5a3. a report drawn from part of the hours stays refused once the warning is gone", async () => {
  const E = harness({ inWindow: H.times, times: H.times, jobs: H.jobs, employees: EMPLOYEES, runs: H.runs, short: true });
  await E.runExport();
  assert.equal(E.files.length, 0);
});
t("5b. a readable overtime rule raises no warning", () =>
  assert.ok(!/otRuleUnreadable/.test(H.notes.payrollNote.textContent),
            "warned about the overtime rule when the read succeeded"));
const U = await run({ ot: { ok: false, otAfter: 40, otMult: 1.5 } });
t("5c. ...when it happens", () =>
  assert.match(U.notes.payrollNote.textContent, /otRuleUnreadable/));
await ta("5d. unapproved shifts are counted out loud", async () => {
  const S = await run({ inWindow: [...ALL, { ...DANA[0], approved_at: null }] });
  assert.match(S.notes.payrollNote.textContent, /payrollExcludedLine\|1/);
});
t("5e. the estimate disclaimer travels with every export", () =>
  assert.match(H.notes.payrollNote.textContent, /payrollEstimateNote/));
t("5f. no text row inside the file, which gets imported", () => {
  for (const r of F.rows) {
    assert.ok(r.length === F.header.length, "a row has " + r.length + " cells, not " + F.header.length);
    assert.ok(!/note|estimate|total/i.test(String(r[0])),
              "a row labelled " + r[0] + " would import as a crew member");
  }
});
t("5g. every row is a real person from the fixture", () =>
  assert.deepEqual([...new Set(F.rows.map(r => r[0]))].sort(), ["Dana", "Luis", "Sam"]));

console.log("6. CANARY -- the pre-fix arithmetic, run");
// Not a claim about the page: the old line, executed, to show the checks above
// would have caught what it did.
const oldExport = shifts => {
  const byWho = {};
  shifts.forEach(s => {
    const emp = EMPLOYEES.find(e => e.sync_id === s.employee_sync_id);
    const key = emp ? (emp.name || "Unnamed") : "Unassigned";
    byWho[key] = byWho[key] || { shifts: 0, hours: 0, pay: 0 };
    const h = (new Date(s.ended_at) - new Date(s.started_at)) / 3600000;
    byWho[key].shifts++; byWho[key].hours += h; byWho[key].pay += h * (s.hourly_rate || 0);
  });
  return byWho;
};
const OLD = oldExport(ALL.filter(s => H.isPayableShift(s)));
near("6a. CANARY: it paid Dana clock hours with no premium", OLD.Dana.pay, DANA_OLD);
t("6b. CANARY: which is not what she is owed", () =>
  assert.notEqual(OLD.Dana.pay.toFixed(2), DANA_RIGHT.toFixed(2)));
near("6c. CANARY: it paid Luis nothing at all", OLD.Luis.pay, 0);
t("6d. CANARY: for a job worth $1,600", () =>
  assert.equal(grossOf("Luis").toFixed(2), LUIS_RIGHT.toFixed(2)));
near("6e. CANARY: it counted Dana's unpaid breaks as hours", OLD.Dana.hours, 54);
t("6f. CANARY: and gave no week, so no threshold could apply", () =>
  assert.ok(!("ws" in OLD.Dana)));

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
