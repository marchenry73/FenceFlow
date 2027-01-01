// SS36 "Data integrity across every calculation": estimated pay, including
// the overtime split.
//
// This one is NOT a parity check between the app and the office, because
// there is no app-side equivalent to check against: overtime exists only in
// website/dashboard.html's renderPay(). Grepping the whole repo for
// "overtime" turns up nothing under app/src or supabase/functions -- CrewPay.kt
// (the app's pay engine) computes straight hours * rate with no weekly
// threshold or multiplier at all. That is reported as a finding below, not
// fixed here (out of scope: this file only adds tests).
//
// So what this file guards is the ONE calculation that exists: the office's
// own weekly overtime split, run for real (not hand-copied) by pulling the
// actual renderPay() function out of dashboard.html and driving it with a
// stub DOM, exactly the way tests/office-pricing.test.mjs pulls out
// pricedByReadout/officePricingErrorMessage. This is the same code a
// contractor's browser runs -- not a reimplementation that could quietly
// drift from it.
//
// Units: hours are plain float hours, rate is dollars/hour, gross is
// dollars (rendered through money(), which formats plain numbers -- no
// cents scaling anywhere in this file's chain of functions).
//
//   npx tsx tests/downstream-pay-overtime.test.mjs
import { readFileSync } from "node:fs";
import { loadTL } from "./a27-pricelist-lib.mjs";

/* The office page and the pay library, or whatever A27_PAGE / A249_PAY name
   -- the same convention the a27-* tests use, so a canary sweep can point
   these checks at a scratch copy with the overtime premium removed and watch
   them go red. Added 7 Dec 2026: this file read fixed paths, so a sweep
   against a broken copy of the page reported it green and told me nothing. */
const src = readFileSync(process.env.A27_PAGE || "website/dashboard.html", "utf8");
// runBuiltFeet, jobBuiltFeet, shiftCountsForPay, perFootShareFeet,
// perFootPayForJob and perFootCredits now live in website/js/lib/pay.mjs (the
// first slice of the split -- see docs/OFFICE_SPLIT_PLAN.md), exported there
// instead of declared as a bare `function name(...)`, so both are searched.
const moduleSrc = readFileSync(process.env.A249_PAY || "website/js/lib/pay.mjs", "utf8");

const grabFn = (name) => {
  for (const [text, prefix] of [[src, "function "], [moduleSrc, "export function "]]) {
    const start = text.indexOf(prefix + name + "(");
    if (start < 0) continue;
    let i = text.indexOf("{", start), depth = 0;
    for (let j = i; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") { depth--; if (!depth) return text.slice(start + (prefix.length - "function ".length), j + 1); }
    }
    throw new Error("unbalanced: " + name);
  }
  throw new Error("not found: " + name);
};

const grabConst = (name) => {
  const m = src.match(new RegExp("const " + name + "\\s*=\\s*([0-9.]+);"));
  if (!m) throw new Error("not found: const " + name);
  return m[0];
};

/**
 * Builds a runnable renderPay() bound to a fake DOM and a fake `times`/
 * `employees` array, so the REAL function body (not a copy) can be driven
 * from a plain array of shifts and its actual output rows read back.
 *
 * withRenderPay(shifts, employees) -> array of {who, weekOf, reg, ot, rate, gross}
 */
function withRenderPay(shifts, employees, ot = { otAfter: 40, otMult: 1.5 }) {
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) elements.set(id, { id, style: {}, textContent: "", innerHTML: "" });
    return elements.get(id);
  };
  const code = [
    grabConst("OT_AFTER_HOURS"),
    grabConst("OT_MULTIPLIER"),
    // The rate cell's unit word, hourly and per-foot alike (a296). A one-line
    // const, so lifted by its line; grabFn only finds `function NAME(`.
    (() => {
      const i = src.indexOf("const fmtRate =");
      if (i < 0) throw new Error("not found: const fmtRate");
      return src.slice(i, src.indexOf("\n", i));
    })(),
    grabFn("weekStart"),
    grabFn("hoursOf"),
    // renderPay pays NET of a recorded unpaid break now, so it calls these
    // three. They are lifted from the page rather than stubbed: a stub would
    // let the real ones drift while this kept passing, which is exactly how
    // the office and the phone ended up disagreeing about the catalog.
    grabFn("breakRecorded"),
    grabFn("breakHoursOf"),
    grabFn("paidHoursOf"),
    grabFn("shiftWhoName"),
    // Per-foot pay (a per-foot worker is paid by footage, not hours). Lifted
    // for the same reason as the break helpers; with no per-foot employee in
    // these fixtures they must leave every hourly figure unchanged.
    grabFn("runBuiltFeet"),
    grabFn("jobBuiltFeet"),
    grabFn("shiftCountsForPay"),
    grabFn("perFootShareFeet"),
    grabFn("perFootPayForJob"),
    grabFn("perFootCredits"),
    grabFn("isPerFootShift"),
    grabFn("perFootByWeek"),
    // The arithmetic renderPay used to hold inline moved into payWeekRows on
    // 7 Dec 2026, so that the payroll CSV could run the same arithmetic
    // instead of only the same row predicate. Lifted, not stubbed, for the
    // same reason as everything else in this list: the figures this file
    // checks are produced in there now.
    grabFn("payWeekRows"),
    // renderPay now asks ONE shared predicate whether a shift is payable,
    // rather than testing t.ended_at itself -- the Pay tab and the payroll CSV
    // had two different ideas of "payable" and the tab was paying shifts that
    // had been turned down. Lifted from the page for the same reason as the
    // break helpers: a stub here would let the real rule drift while this kept
    // passing.
    grabFn("isPayableShift"),
    // The warning about hours paid twice (a675).
    grabFn("blankWorkerId"), grabFn("shiftState"), grabFn("overlapsAmong"), grabFn("countPaidTwice"),
    // renderPay calls this to say when the overtime RULE could not be read,
    // as against the company not having set one (26 Nov 2026). Lifted, not
    // stubbed: a stub would let the real note stop appearing with this still
    // green. `ot.ok` is undefined in this harness's fixtures, which is the
    // "read fine" case -- the note stays empty and the arithmetic below is
    // untouched.
    grabFn("renderOtReadNote"),
    grabFn("renderPay"),
  ].join("\n\n");
  // renderPay renders its labels through the page translator, which lives far
  // outside the slice this harness evaluates -- so without it the test dies
  // with "tr is not defined". A translation pass broke it, not a change in the
  // pay arithmetic it exists to guard. The real English table is lifted from
  // the page and read here, so the assertions still compare against the words
  // the page actually ships rather than a stub that could drift from them.
  const TL_EN = loadTL(src).en;
  const tr = (k, ...a) => { let t = TL_EN[k] ?? k; for (const v of a) t = String(t).replace('%s', v); return t; };

  // timesInWholeWeeks() arrived with the Time tab's filter on 21 October
  // 2026. renderPay reads it instead of `times` directly, so this harness has
  // to supply it or the lift fails with "timesInWholeWeeks is not defined" --
  // which is what the publish gate caught. Here it returns the fixture
  // unchanged: this test is about the overtime arithmetic, and a filter that
  // narrowed the fixture would quietly change which hours the sums run on.
  const fn = new Function(
    "times", "employees", "d", "$", "esc", "money", "ot", "tr", "jobs", "runs",
    "timesInWholeWeeks", "dateLocale", "timeFilter", "timeRangeBounds",
    code + "\nrenderPay(ot);\nreturn {rowsHtml: $('payWeekRows').innerHTML};"
  );
  const d = (s) => (s ? new Date(s) : null);
  const esc = (s) => String(s ?? "");
  const money = (n) => "$" + Number(n).toFixed(2);
  const $ = el;
  const result = fn(shifts, employees, d, $, esc, money, ot, tr, [], [], () => shifts, () => "en-US",
    { range: "all", who: "", job: "" }, () => ({ from: null, to: null }));
  return { rowsHtml: result.rowsHtml };
}

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " — " + detail : ""}`); }
};

const EMP = [{ sync_id: "e1", name: "Alex" }];
// A single week (Sun-Sat), one employee, 46 hours worked at $20/hr across
// two shifts so the rate-weighting logic also runs.
/* approved_at added 24 Nov 2026, and it is not cosmetic.
   These fixtures carried only started_at/ended_at, which was enough while
   renderPay tested `t.ended_at` alone -- the bug that let the Pay tab pay a
   shift nobody had signed off. Now that it asks the shared payable predicate,
   an unapproved fixture renders nothing and this file's whole purpose (the
   40-hour threshold and the 1.5x multiplier) would silently stop being
   exercised: every expectation would read $0.00 and agree with itself.
   So these are APPROVED shifts, which is what a Pay tab fixture must be, and
   the assertion below proves the fixture really has that property rather than
   trusting this comment. Turning down a shift is covered by a195. */
const shift = (startIso, hours, rate) => ({
  employee_sync_id: "e1",
  started_at: startIso,
  ended_at: new Date(new Date(startIso).getTime() + hours * 3600000).toISOString(),
  approved_at: "2026-09-14T12:00:00.000Z",
  rejected_at: null,
  hourly_rate: rate,
});

console.log("\n1. The 40-hour weekly threshold and 1.5x multiplier, run for real:");
{
  // Monday 2026-09-07 (a Monday; week start is Sunday 2026-09-06).
  // 30 hrs at $20/hr, then 16 hrs at $20/hr -> 46 total.
  // reg = min(46,40) = 40, ot = 46-40 = 6.
  // gross = 40*20 + 6*20*1.5 = 800 + 180 = 980.
  const shifts = [
    shift("2026-09-07T08:00:00.000Z", 30, 20),
    shift("2026-09-10T08:00:00.000Z", 16, 20),
  ];
  const { rowsHtml } = withRenderPay(shifts, EMP);
  ok("46 hours at $20/hr splits into 40 regular + 6 overtime",
    rowsHtml.includes(">40.00<") && rowsHtml.includes(">6.00<"),
    `rows: ${rowsHtml}`);
  ok("gross pay includes the 1.5x overtime premium ($980.00, not $920.00 straight-time)",
    rowsHtml.includes("$980.00"),
    `rows: ${rowsHtml}`);
  // The hourly rate names its unit, like a per-foot rate does (a296).
  ok("the hourly rate cell reads $20.00/hr, not a bare $20.00",
    rowsHtml.includes(">$20.00/hr<"), `rows: ${rowsHtml}`);
}

console.log("\n2. Under the 40-hour threshold: no overtime at all:");
{
  const shifts = [shift("2026-09-07T08:00:00.000Z", 35, 25)];
  const { rowsHtml } = withRenderPay(shifts, EMP);
  // reg=35, ot=0 -> shown as an em dash, not "0.00".
  ok("35 hours shows all-regular, overtime column reads as an em dash (no phantom OT)",
    rowsHtml.includes(">35.00<") && rowsHtml.includes(">—<"),
    `rows: ${rowsHtml}`);
  ok("gross is plain straight time: 35 * $25 = $875.00",
    rowsHtml.includes("$875.00"), `rows: ${rowsHtml}`);
}

console.log("\n3. Exactly 40 hours is the boundary, not the first overtime hour:");
{
  const shifts = [shift("2026-09-07T08:00:00.000Z", 40, 10)];
  const { rowsHtml } = withRenderPay(shifts, EMP);
  ok("exactly 40 hours is entirely regular (reg=40.00, no OT) -- the threshold is > 40, not >= 40",
    rowsHtml.includes(">40.00<") && rowsHtml.includes(">—<") && rowsHtml.includes("$400.00"),
    `rows: ${rowsHtml}`);
}

// ---------------------------------------------------------------------------
// CANARIES: plant the wrong rule in the SAME source string this file grabs
// from, one substitution at a time, and prove the resulting number is
// visibly wrong before trusting the passing checks above.
console.log("\n4. Canaries -- plant a wrong OT rule and watch it misfire:");

{
  // PLANTED FAILURE 1: multiplier of 1.0 (i.e. no overtime premium at all --
  // the bug this feature exists to prevent, silently paying straight time
  // for overtime hours). renderPay(ot) takes the multiplier as data (so a
  // company setting can override the federal default), so planting the bug
  // means passing the broken ot object through the REAL, unmodified
  // renderPay body -- exactly how a bad company_settings row would misfire
  // in production.
  const shifts = [shift("2026-09-07T08:00:00.000Z", 30, 20), shift("2026-09-10T08:00:00.000Z", 16, 20)];
  const { rowsHtml } = withRenderPay(shifts, EMP, { otAfter: 40, otMult: 1.0 });
  ok("PLANTED FAILURE: otMult=1.0 pays $920.00 straight time instead of the " +
     "correct $980.00 with the 1.5x premium (proves this check can fail)",
    rowsHtml.includes("$920.00") && !rowsHtml.includes("$980.00"),
    `rows: ${rowsHtml}`);
}
{
  // PLANTED FAILURE 2: threshold moved to 30 hours instead of 40 -- proves
  // the "exactly 40 hours has no OT" check above is load-bearing, not
  // accidentally true for any threshold.
  const shifts = [shift("2026-09-07T08:00:00.000Z", 40, 10)];
  const { rowsHtml } = withRenderPay(shifts, EMP, { otAfter: 30, otMult: 1.5 });
  ok("PLANTED FAILURE: a 30-hour threshold wrongly finds 10 hours of overtime on a " +
     "40-hour week that should be all-regular (proves the boundary check can fail)",
    rowsHtml.includes(">10.00<"),
    `rows: ${rowsHtml}`);
}

console.log(`\n${pass} of ${pass + fail} checks passed`);
console.log(
  "\nCLOSED 24 Nov 2026. This line used to read: 'FINDING: there is no overtime " +
  "concept anywhere in the app -- CrewPay.kt pays hours * rate with no weekly " +
  "threshold or multiplier.' That stopped being true and the note stayed, which " +
  "makes it worse than no note: it tells the reader a money rule is missing when " +
  "it is built. CrewPay.kt:26-27 declares AFTER_HOURS = 40.0 and MULTIPLIER = 1.5, " +
  "its header says it mirrors dashboard.html's OT_AFTER_HOURS / OT_MULTIPLIER, " +
  "and both sides read the same ot_after_hours / ot_multiplier company settings. " +
  "\nWhat IS still worth knowing: the two halves agreed on overtime and then " +
  "disagreed about the unpaid break instead -- the phone paid raw clock hours " +
  "while the office subtracted a recorded break -- which is what a190 now pins. " +
  "Check the break and the overtime rule together; they are one figure."
);
if (fail) process.exit(1);
