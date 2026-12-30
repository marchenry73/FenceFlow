// a814: the payroll export knows what the files before it held (r145).
//
// Nothing recorded which shifts and which per-foot pay had been in a payroll
// file. A shift approved after its week's file was made, or per-foot pay whose
// date moved, was in no file or in two, and the office was told to "check it
// was paid" at best. The page now notes down what each file held and names, in
// the next one, what is in it twice, what is in none and what changed since.
//
// The page's own click handler and its two database calls, lifted and run
// against a stand-in that keeps rows the way r145's SQL does. The SQL itself is
// only read: no Postgres here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { perFootCredits } from "../website/js/lib/pay.mjs";
import { againstFiled, fileHeld } from "../website/js/lib/payroll-filed.mjs";
import { src, grab, grabConstLine } from "./a27-pricelist-lib.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const SQL = readFileSync(new URL("../supabase_r145_what_a_payroll_file_held.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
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
const from = src.indexOf("/* PAYROLL FILES ALREADY MADE (r145)"), to = src.indexOf("/* END PAYROLL FILES ALREADY MADE */");
assert.ok(from > 0 && to > from, "the page's block");
const BLOCK = src.slice(from, to);
const NAMES = ["payWeekRows", "weekStart", "localDayStr", "isPayableShift", "isPerFootShift", "shiftWhoName", "paidHoursOf",
  "hoursOf", "breakHoursOf", "breakRecorded", "perFootByWeek", "blankWorkerId", "shiftState", "overlapsAmong", "countPaidTwice",
  "jobBySync"];

const FAY = { sync_id: "fay", name: "Fay", pay_type: "PER_FOOT", per_foot_rate: 8 };
const GUS = { sync_id: "gus", name: "Gus", pay_type: "PER_FOOT", per_foot_rate: 8 };
const DAN = { sync_id: "dan", name: "Dan", pay_type: "HOURLY", hourly_rate: 20 };
const RUNS = [{ job_sync_id: "j", manual_linear_feet: 100 }];
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const job = (over) => ({ sync_id: "j", customer_name: "Miller", status: "COMPLETED", assigned_employee_sync_id: "fay", ...over });
let made = 0;
// Dan is paid by the hour, on another job: on this one he would be its crew.
const shift = (who, y, m, d, over) => ({ sync_id: "t" + ++made, employee_sync_id: who, job_sync_id: who === "dan" ? "other" : "j", hourly_rate: who === "dan" ? 20 : 0,
  started_at: at(y, m, d, 8), ended_at: at(y, m, d, 16), approved_at: at(y, m, d, 20), break_minutes: 0, ...over });
const week = (y, m, d) => ({ from: at(y, m, d, 0), to: at(y, m, d + 6, 23) });
const W1 = week(2027, 1, 10), W2 = week(2027, 1, 17), W3 = week(2027, 1, 24);

/** r145's table: one row per item and week, the newest feet and pay kept. */
function database({ before145 = false, readFails = false, noteFails = false } = {}) {
  const rows = new Map(), calls = [];
  let clock = 0;
  return { rows, calls, rpc: async (name, args) => {
    calls.push(name);
    if (before145) return { error: { code: "PGRST202" } };
    if (name === "payroll_filed") {
      if (readFails) throw new Error("offline");
      const all = [...rows.values()], of = (p) => all.filter((r) => r.item.startsWith(p));
      const l = (r) => r.at >= rows.get("week|" + r.week).at;
      return { data: JSON.parse(JSON.stringify({ weeks: of("week").map((r) => r.week),
        shifts: [...of("s:"), ...of("f:")].map((r) => ({ k: r.item.slice(2), w: r.week, h: r.item[0] === "s", f: r.f ?? null, l: l(r) })),
        credits: of("c:").map((r) => ({ k: r.item.slice(2), w: r.week, f: r.f, p: r.p, at: r.at, l: l(r) })) })) };
    }
    if (noteFails) return { error: { message: "no" } };
    const a = JSON.parse(JSON.stringify(args)), when = new Date(1e12 + ++clock * 1000).toISOString();
    const put = (item, w, f, p) => rows.set(item + "|" + w, { item, week: w, f, p, at: when });
    a.p_weeks.forEach((w) => put("week", w));
    a.p_shifts.forEach((s) => put((s.h ? "s:" : "f:") + s.k, s.w, s.f));
    a.p_credits.forEach((c) => put("c:" + c.k, c.w, c.f, c.p));
    return { data: true };
  } };
}

async function run({ db, jobs = [], times = [], employees = [FAY, GUS, DAN], runs = RUNS, credits = perFootCredits, ...range }) {
  const note = { textContent: "" }, files = [];
  const inRange = times.filter((t) => t.started_at >= range.from && t.started_at <= range.to);
  const scope = {
    tr: (k, ...a) => [k, ...a].join("|"), $: () => note, loadWarnings: [], perFootCredits: credits, againstFiled, fileHeld, db,
    fmtHrs: (v, n) => Number(v).toFixed(n), console: { warn() {} },
    downloadCsv: (name, header, rows) => files.push(rows),
    getOtSettings: async () => ({ ok: true, otAfter: 40, otMult: 1.5 }),
    shiftNeedsAWorker: () => false,
    window: { _repExport: { times: inRange, from: Date.parse(range.from), to: Date.parse(range.to) } },
    jobs, times, employees, runs,
  };
  const code = [grabConstLine("d"), grabConstLine("money"), ...NAMES.map((n) => grab(n)), BLOCK,
    "return async () => {" + handlerBody() + "};"].join("\n\n");
  await new Function(...Object.keys(scope), code)(...Object.values(scope))();
  return { note: note.textContent, rows: files[0] ?? null };
}
const NEW = /payroll(Again|InNoFile|InOlderFile|Changed|FiledUnread|NotNoted)/;

test("week after week with nothing moved: no new sentence, also when a week is exported again", async () => {
  const db = database(), jobs = [job({ completed_at: at(2027, 1, 12) })];
  const times = [shift("fay", 2027, 1, 12), shift("dan", 2027, 1, 13), shift("dan", 2027, 1, 20)];
  for (const w of [W1, W1, W2, { from: W1.from, to: W2.to }]) {
    const r = await run({ db, jobs, times, ...w });
    assert.ok(r.rows, r.note);
    assert.doesNotMatch(r.note, NEW);
  }
  assert.deepEqual([...db.rows.values()].filter((r) => r.item === "week").map((r) => r.week), ["2027-01-10", "2027-01-17"]);
});

test("a shift approved after its week's file was made is named, once per person and week, until that week is exported again", async () => {
  const db = database(), times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, times, ...W1 });
  times.push(shift("dan", 2027, 1, 13), shift("dan", 2027, 1, 14));   // approved since
  const next = await run({ db, times, ...W2 });
  assert.match(next.note, /payrollInNoFile\|Dan, 16\.00 h \(2027-01-10\)/);
  assert.equal(next.rows.length, 1, "named, not paid here");
  assert.doesNotMatch((await run({ db, times, ...W1 })).note, NEW, "it is in this one");
  assert.doesNotMatch((await run({ db, times, ...W2 })).note, NEW);
});

test("a period with nothing to pay still names what was missed, and notes nothing down", async () => {
  const db = database(), times = [shift("dan", 2027, 1, 11)];
  await run({ db, times, ...W1 });
  times.push(shift("dan", 2027, 1, 13));
  const size = db.rows.size, r = await run({ db, times, ...W3 });
  assert.equal(r.rows, null);
  assert.match(r.note, /^payrollNothing payrollInNoFile\|Dan, 8\.00 h \(2027-01-10\)$/);
  assert.equal(db.rows.size, size);
});

test("a call-back after the file was made: the newcomer is in no file, the first person's share changed", async () => {
  const db = database(), jobs = [job({ completed_at: at(2027, 1, 12) })], times = [shift("fay", 2027, 1, 12)];
  await run({ db, jobs, times, ...W1 });
  times.push(shift("gus", 2027, 1, 19));
  const r = await run({ db, jobs, times, ...W2 });
  assert.match(r.note, /payrollInNoFile\|Gus, Miller, \$400\.00 \(2027-01-10\)/);
  assert.match(r.note, /payrollChanged\|Fay, Miller, \$800\.00 → \$400\.00 \(2027-01-10\)/);
  // The guess is not printed beside the fact.
  assert.doesNotMatch(r.note, /payrollDatedEarlier/);
  assert.doesNotMatch(r.note, /Gus.*h \(/, "paid by the foot: the hours are not owed");
});

test("the same person back on a job already in a file: nothing is owed, so nothing is said", async () => {
  const db = database(), jobs = [job({ completed_at: at(2027, 1, 12) })], times = [shift("fay", 2027, 1, 12)];
  await run({ db, jobs, times, ...W1 });
  times.push(shift("fay", 2027, 1, 19));
  const r = await run({ db, jobs, times, ...W2 });
  assert.doesNotMatch(r.note, NEW);
  assert.doesNotMatch(r.note, /payrollDatedEarlier/);
  // Without a record the old question is still asked.
  assert.match((await run({ db: database({ before145: true }), jobs, times, ...W2 })).note, /payrollDatedEarlier\|Fay/);
});

test("pay that moved to another week after its file is named in the second file", async () => {
  const db = database(), times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, times, jobs: [job({ updated_at: at(2027, 1, 12) })], ...W1 });   // no finish day: the last edit
  const r = await run({ db, times, jobs: [job({ updated_at: at(2027, 1, 19) })], ...W2 });
  assert.match(r.note, /payrollAgain\|Fay, Miller, \$800\.00 \(2027-01-17\)/);
  assert.doesNotMatch(r.note, /payrollDatedByEdit/);
});

test("a raise is not a change to what was built; pay that had no rate when the file was made is owed", async () => {
  const db = database(), jobs = [job({ completed_at: at(2027, 1, 12) })], times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, jobs, times, ...W1 });
  const raised = { ...FAY, per_foot_rate: 9 };
  assert.doesNotMatch((await run({ db, jobs, times, employees: [raised, DAN], ...W2 })).note, NEW);
  const blank = database();
  await run({ db: blank, jobs, times, employees: [{ ...FAY, per_foot_rate: 0 }, DAN], ...W1 });
  assert.match((await run({ db: blank, jobs, times, ...W2 })).note, /payrollInNoFile\|Fay, Miller, \$800\.00/);
});

// Review, 30 Dec 16:00. Whether the first file was only looked at or was the
// one she was paid from is not known here. "In no payroll file" about pay the
// first file had reads as "unpaid" and gets it paid twice, so it is named as
// what it is: in an earlier file, not in the week's newest.
test("in the week's first file, reopened, left out of its second, finished again: named as in an earlier file, never as in none", async () => {
  const db = database(), dan = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  const done = [job({ completed_at: at(2027, 1, 12) })], open = [job({ status: "IN_PROGRESS", completed_at: at(2027, 1, 12) })];
  await run({ db, times: dan, jobs: done, ...W1 });
  await run({ db, times: dan, jobs: open, ...W1 });
  const r = await run({ db, times: dan, jobs: done, ...W2 });
  assert.match(r.note, /payrollInOlderFile\|Fay, Miller, \$800\.00 \(2027-01-10\)/);
  assert.doesNotMatch(r.note, /payrollInNoFile/);
  assert.doesNotMatch(r.note, /payrollDatedEarlier/, "said once");
  // Exported again, the week's newest file has it.
  assert.doesNotMatch((await run({ db, times: dan, jobs: done, ...W1 })).note, NEW);
});

test("a shift in its week's first file, left out of the second, then approved again: in an earlier file, not in none", async () => {
  const db = database(), back = shift("dan", 2027, 1, 13), times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18), back];
  await run({ db, times, ...W1 });
  const approved = back.approved_at;
  back.approved_at = null;                      // taken back for a correction
  await run({ db, times, ...W1 });
  back.approved_at = approved;
  const r = await run({ db, times, ...W2 });
  assert.match(r.note, /payrollInOlderFile\|Dan, 8\.00 h \(2027-01-10\)/);
  assert.doesNotMatch(r.note, /payrollInNoFile/);
});

test("corrected to another week, and its first week exported again without it: the second week's file does not have it a second time", async () => {
  const db = database(), moved = shift("dan", 2027, 1, 13), times = [shift("dan", 2027, 1, 11), moved];
  await run({ db, times, ...W1 });
  Object.assign(moved, { started_at: at(2027, 1, 18, 8), ended_at: at(2027, 1, 18, 16) });
  await run({ db, times, ...W1 });              // the file that was paid from: without it
  assert.doesNotMatch((await run({ db, times, ...W2 })).note, NEW, "taking it out of this file would leave it unpaid");
});

test("hours corrected after the week's file was made are named, with both figures, until that week is exported again", async () => {
  const db = database(), fixed = shift("dan", 2027, 1, 13), times = [shift("dan", 2027, 1, 11), fixed, shift("dan", 2027, 1, 18)];
  await run({ db, times, ...W1 });
  fixed.ended_at = at(2027, 1, 13, 18);         // 8 h became 10 h
  const r = await run({ db, times, ...W2 });
  assert.match(r.note, /payrollChanged\|Dan, 8\.00 h → 10\.00 h \(2027-01-10\)/);
  assert.equal(r.rows.length, 1, "named, not paid here");
  assert.match((await run({ db, times, ...W1 })).note, /payrollChanged\|Dan, 8\.00 h → 10\.00 h/, "the file that puts it right says what it puts right");
  assert.doesNotMatch((await run({ db, times, ...W2 })).note, NEW);
});

test("pay dated by the job's last edit is asked about on every export of its week, not only the first", async () => {
  const db = database(), times = [shift("dan", 2027, 1, 11)], jobs = [job({ updated_at: at(2027, 1, 12) })];
  for (let i = 0; i < 2; i++) assert.match((await run({ db, times, jobs, ...W1 })).note, /payrollDatedByEdit\|Fay, Miller/);
});

test("pay that was in a file and is no longer earned is named, for as long as the job and the person are paid that way", async () => {
  const db = database(), dan = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, times: dan, jobs: [job({ completed_at: at(2027, 1, 12) })], ...W1 });
  const open = [job({ status: "IN_PROGRESS", completed_at: at(2027, 1, 12) })];
  assert.match((await run({ db, times: dan, jobs: open, ...W2 })).note, /payrollChanged\|Fay, Miller, \$800\.00 → \$0\.00 \(2027-01-10\)/);
  assert.doesNotMatch((await run({ db, times: dan, jobs: [], ...W2 })).note, NEW, "the job is gone");
  assert.doesNotMatch((await run({ db, times: dan, jobs: open, employees: [{ ...FAY, pay_type: "HOURLY" }, DAN], ...W2 })).note, NEW);
});

test("a shift corrected to another week after its file is named in the second one; given to somebody else, it is owed to them", async () => {
  const db = database(), moved = shift("dan", 2027, 1, 13), times = [shift("dan", 2027, 1, 11), moved];
  await run({ db, times, ...W1 });
  Object.assign(moved, { started_at: at(2027, 1, 18, 8), ended_at: at(2027, 1, 18, 16) });
  assert.match((await run({ db, times, ...W2 })).note, /payrollAgain\|Dan, 8\.00 h \(2027-01-17\)/);

  const db2 = database(), given = shift("dan", 2027, 1, 13), ann = { sync_id: "ann", name: "Ann", pay_type: "HOURLY", hourly_rate: 20 };
  const t2 = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18), given];
  await run({ db: db2, times: t2, ...W1 });
  given.employee_sync_id = "ann";
  assert.match((await run({ db: db2, times: t2, employees: [DAN, ann], ...W2 })).note, /payrollInNoFile\|Ann, 8\.00 h \(2027-01-10\)/);
});

test("switched between hourly and per-foot after the file: what was paid one way is not owed the other", async () => {
  const jobs = [job({ completed_at: at(2027, 1, 12) })];
  const times = [shift("fay", 2027, 1, 12, { hourly_rate: 20 }), shift("dan", 2027, 1, 18)];
  const hourly = { ...FAY, pay_type: "HOURLY", hourly_rate: 20 };
  for (const [then, now] of [[hourly, FAY], [FAY, hourly]]) {
    const db = database();
    await run({ db, jobs, times, employees: [then, DAN], ...W1 });
    assert.doesNotMatch((await run({ db, jobs, times, employees: [now, DAN], ...W2 })).note, NEW);
  }
});

test("a week no recorded file covered is not called missed", async () => {
  const db = database(), jobs = [job({ completed_at: at(2027, 1, 12) })], times = [shift("dan", 2027, 1, 13), shift("dan", 2027, 1, 18)];
  assert.doesNotMatch((await run({ db, jobs, times, ...W2 })).note, NEW);
});

test("before r145 the file is made and nothing else happens; a failed read or note never holds it back", async () => {
  const times = [shift("dan", 2027, 1, 11)];
  const old = database({ before145: true }), a = await run({ db: old, times, ...W1 });
  assert.ok(a.rows);
  assert.doesNotMatch(a.note, NEW);
  assert.deepEqual(old.calls, ["payroll_filed"]);
  const deaf = database({ readFails: true }), b = await run({ db: deaf, times, ...W1 });
  assert.ok(b.rows);
  assert.match(b.note, /payrollFiledUnread/);
  assert.deepEqual(deaf.calls, ["payroll_filed", "note_payroll_file"], "still noted down");
  assert.equal((await run({ db: database({ readFails: true }), times, ...W3 })).note, "payrollNothing", "no file, nothing in it to look for");
  const c = await run({ db: database({ noteFails: true }), times, ...W1 });
  assert.ok(c.rows);
  assert.match(c.note, /payrollEstimateNote payrollNotNoted$/);
});

test("a long list is cut, with how many more", async () => {
  const crew = Array.from({ length: 15 }, (_, i) => ({ sync_id: "p" + i, name: "P" + i, pay_type: "HOURLY", hourly_rate: 20 }));
  const db = database(), times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, times, ...W1 });
  crew.forEach((p) => times.push(shift(p.sync_id, 2027, 1, 12, { hourly_rate: 20 })));
  const r = await run({ db, times, employees: [DAN, ...crew], ...W2 });
  assert.match(r.note, /P11, 8\.00 h \(2027-01-10\); \+3 /);
  assert.doesNotMatch(r.note, /P12,/);
});

test("canary: without the comparison a missed shift is silent", async () => {
  const db = database({ before145: true }), times = [shift("dan", 2027, 1, 11), shift("dan", 2027, 1, 18)];
  await run({ db, times, ...W1 });
  times.push(shift("dan", 2027, 1, 13));
  assert.doesNotMatch((await run({ db, times, ...W2 })).note, /Dan/);
});

test("every sentence is in every language", () => {
  for (const [key, holes] of [["payrollAgain", 1], ["payrollInNoFile", 1], ["payrollInOlderFile", 1], ["payrollChanged", 1], ["payrollFiledUnread", 0], ["payrollNotNoted", 0]]) {
    const said = [en, es, fr].map((t) => t[key]);
    for (const s of said) assert.equal(String(s).split("%s").length - 1, holes, key);
    assert.equal(new Set(said).size, 3, key);
    assert.ok(BLOCK.includes(`'${key}'`) || handlerBody().includes(`'${key}'`), key);
  }
});

test("the SQL: not applied, the table closed, both doors behind SEE_PAY and shut to anon", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /enable row level security;\nrevoke all on public\.payroll_filed_items from public, anon, authenticated;/);
  for (const name of ["payroll_filed()", "note_payroll_file(p_weeks"]) {
    const i = SQL.indexOf("create or replace function public." + name);
    const fn = SQL.slice(i, SQL.indexOf("end $f$;", i));
    assert.ok(i > 0 && fn.length > 100, name);
    assert.match(fn, /security definer set search_path to ''/);
    assert.match(fn, /has_permission\('SEE_PAY'\)/);
    assert.match(fn, /company_is_suspended\(\) is not false/);
    assert.match(fn, /from public\.profiles where id = auth\.uid\(\)/);
  }
  assert.match(SQL, /revoke all\s+on function public\.payroll_filed\(\) from public, anon;/);
  assert.match(SQL, /revoke all\s+on function public\.note_payroll_file\(date\[\], jsonb, jsonb\) from public, anon;/);
  // What the page sends is what the function reads.
  assert.match(SQL, /f\.item = 'week' and f\.week = i\.week/);
  assert.equal(SQL.split("'l', i.last_at >= f.last_at").length - 1, 2, "shifts and per-foot pay both say whether the newest file had them");
  const sent = fileHeld({ weeks: new Set(["2027-01-10"]), weekOf: () => "2027-01-10", perFoot: () => false, hoursOf: () => 7.5, shifts: [{ sync_id: "a", started_at: "x" }],
    credits: [{ empSyncId: "e", jobSyncId: "j", pay: 1, share: 2, finishedAt: "x" }] });
  assert.deepEqual(Object.keys(sent), ["p_weeks", "p_shifts", "p_credits"]);
  assert.deepEqual(sent.p_shifts[0], { k: "a:", w: "2027-01-10", h: true, f: 7.5 });
  assert.match(SQL, /'h', i\.item like 's:%', 'f', i\.feet,/, "the hours come back");
  // A shift or pay sent in another shape is refused whole, not noted down without it.
  for (const x of ["s", "c"]) assert.ok(SQL.includes(`${x} where ${x} ->> 'k' is null or ${x} ->> 'w' is null`), x);
  for (const k of Object.keys(sent.p_shifts[0])) assert.ok(SQL.includes(`(s ->> '${k}')`), k);
  for (const k of Object.keys(sent.p_credits[0])) assert.ok(SQL.includes(`(c ->> '${k}')`), k);
});
