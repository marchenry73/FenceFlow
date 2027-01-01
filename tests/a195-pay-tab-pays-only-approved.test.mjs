// A195 -- the Pay tab must not pay a shift that was turned down.
//
// Run with:  node --test tests/a195-pay-tab-pays-only-approved.test.mjs
//
// THE BUG. renderPay() took `timesInWholeWeeks().filter(t => t.ended_at)` --
// ended, and nothing else. So a shift the office REJECTED, and a shift nobody
// has signed off yet, both showed up in the estimated-pay table as money owed.
// The payroll CSV on the same page already refused them (it filtered on
// approved_at), so the two office surfaces disagreed with each other about the
// same week: the table said one figure, the export paid another.
//
// THE FIX is one predicate, isPayableShift(), used by BOTH surfaces. Two
// definitions of "payable" is how they drifted apart in the first place, so
// this file checks the single definition AND that each surface calls it --
// a reworded copy in one place is exactly what must not be possible again.
//
// The page is not executed here; the predicate is lifted out of it and run for
// real against vectors, so a future reword cannot quietly change the rule.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* The office page, or the file A27_PAGE names -- the same convention the
   a27-* tests use, and the only way a canary sweep can point these checks at
   a scratch copy with one guard removed and watch them fail. Added 7 Dec 2026
   because the last test in this file had been green for months over a claim
   that was false, and nothing had ever made it go red. */
const src = readFileSync(process.env.A27_PAGE
  || new URL("../website/dashboard.html", import.meta.url), "utf8");

function region(from, to) {
  const i = src.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return src.slice(i, j);
}

/* Comments are stripped before any must-not-contain assertion. This repo has
   been bitten by a check that matched the explanatory comment written beside
   the fix rather than the live code, and reported a fix that was not there. */
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");

// ===================================================== the one definition ===

test("there is exactly ONE definition of a payable shift, and it is a function", () => {
  const hits = [...src.matchAll(/function isPayableShift\s*\(/g)];
  assert.equal(hits.length, 1,
    `isPayableShift is defined ${hits.length} times -- the whole point is that "payable" has one definition`);
});

/** The predicate, lifted out of the page and made runnable. */
function payablePredicate() {
  const m = src.match(/function isPayableShift\s*\(t\)\s*\{[\s\S]*?\n\}/);
  assert.ok(m, "isPayableShift(t) is not in the page, so neither surface can share it");
  // eslint-disable-next-line no-new-func
  return new Function(`${m[0]}; return isPayableShift;`)();
}

test("the predicate itself: ended AND approved AND not turned down", () => {
  const isPayable = payablePredicate();
  const T = "2026-11-02T17:00:00Z";
  const vectors = [
    // [name, row, payable?]
    ["ended, approved, never rejected", { ended_at: T, approved_at: T, rejected_at: null }, true],
    ["ended, waiting for sign-off", { ended_at: T, approved_at: null, rejected_at: null }, false],
    ["ended and TURNED DOWN -- the bug", { ended_at: T, approved_at: null, rejected_at: T }, false],
    ["turned down AND approved (an impossible row; refuse it)",
      { ended_at: T, approved_at: T, rejected_at: T }, false],
    ["still clocked in, somehow approved", { ended_at: null, approved_at: T, rejected_at: null }, false],
    ["still clocked in", { ended_at: null, approved_at: null, rejected_at: null }, false],
    ["ended_at empty string is not an end", { ended_at: "", approved_at: T, rejected_at: null }, false],
    ["approved_at empty string is not an approval", { ended_at: T, approved_at: "", rejected_at: null }, false],
  ];
  for (const [name, row, want] of vectors) {
    assert.equal(isPayable(row), want, `${name}: isPayableShift returned ${isPayable(row)}`);
  }
  // Planted failure: the OLD rule (ended only) must disagree with the new one
  // on the two rows that are the bug. A predicate that passed under either
  // rule would be a check that cannot fail.
  const oldRule = (t) => !!t.ended_at;
  const disagree = vectors.filter(([, row]) => oldRule(row) !== isPayable(row));
  assert.ok(disagree.length >= 2,
    "the new predicate agrees with the old ended-only rule everywhere, so nothing changed");
});

test("it answers a boolean, not a timestamp -- a count of these is a count", () => {
  const isPayable = payablePredicate();
  const v = isPayable({ ended_at: "2026-11-02T17:00:00Z", approved_at: "2026-11-02T17:00:00Z", rejected_at: null });
  assert.equal(typeof v, "boolean", `isPayableShift answered a ${typeof v}`);
});

// ====================================================== both surfaces use it ===

test("the Pay tab filters on the shared predicate, not on ended_at alone", () => {
  const fn = stripComments(region("function renderPay(ot)", "const buckets"));
  assert.match(fn, /isPayableShift/,
    "renderPay no longer uses the shared payable predicate, so the Pay tab has its own idea of what is payable");
  assert.doesNotMatch(fn, /filter\(t\s*=>\s*t\.ended_at\)/,
    "renderPay is back on `filter(t => t.ended_at)` -- it pays shifts that were turned down");
});

test("the payroll CSV filters on the same shared predicate", () => {
  const h = stripComments(region("$('exportPayroll').addEventListener", "downloadCsv('payroll.csv'"));
  assert.match(h, /isPayableShift/,
    "the payroll export no longer uses the shared predicate, so it can drift from the Pay tab again");
  assert.doesNotMatch(h, /filter\(t\s*=>\s*t\.approved_at\)/,
    "the export kept its own private copy of the rule");
});

// ================================= the table itself, rendered for real ======
//
// The predicate vectors above prove the rule. This proves the SURFACE: the
// real renderPay(), lifted out of the page and driven with a stub DOM, must
// put no money against a shift nobody signed off. Source matching alone would
// have passed on a page where the filter was applied to the wrong array.

const payModuleSrc = readFileSync(new URL("../website/js/lib/pay.mjs", import.meta.url), "utf8");

const grabFn = (name) => {
  for (const [text, prefix] of [[src, "function "], [payModuleSrc, "export function "]]) {
    const start = text.indexOf(prefix + name + "(");
    if (start < 0) continue;
    let depth = 0;
    for (let j = text.indexOf("{", start); j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") { depth--; if (!depth) return text.slice(start + prefix.length - "function ".length, j + 1); }
    }
    assert.fail(`unbalanced braces lifting ${name}`);
  }
  assert.fail(`cannot lift ${name}() out of the page -- if it was renamed or moved, this harness has to follow it`);
};

const grabConst = (name) => {
  const m = src.match(new RegExp("const " + name + "\\s*=\\s*([0-9.]+);"));
  assert.ok(m, `const ${name} is gone from the page`);
  return m[0];
};

const grabLine = (startsWith) => {
  const i = src.indexOf(startsWith);
  assert.ok(i >= 0, `${startsWith} is gone from the page`);
  return src.slice(i, src.indexOf("\n", i));
};

/** renderPay() run for real over `shifts`; returns the rendered row HTML. */
function renderPayRows(shifts) {
  const elements = new Map();
  const $ = (id) => {
    if (!elements.has(id)) elements.set(id, { id, style: {}, textContent: "", innerHTML: "" });
    return elements.get(id);
  };
  const code = [
    grabConst("OT_AFTER_HOURS"), grabConst("OT_MULTIPLIER"),
    // The rate cell's unit word, for hourly and per-foot rows alike (a296).
    // A one-line const, so lifted by its line rather than by grabFn.
    grabLine("const fmtRate ="),
    ...["weekStart", "hoursOf", "breakRecorded", "breakHoursOf", "paidHoursOf", "shiftWhoName",
      "runBuiltFeet", "jobBuiltFeet", "shiftCountsForPay", "perFootShareFeet", "perFootPayForJob",
      // renderOtReadNote is new (26 Nov 2026): renderPay calls it to say
      // when the OVERTIME RULE itself could not be read, which is a
      // different sentence from "this company has not set one". Lifted
      // rather than stubbed, so a stub cannot keep this test green while
      // the real note stops appearing.
      "perFootCredits", "isPayableShift", "isPerFootShift", "perFootByWeek",
      // payWeekRows is where renderPay's arithmetic moved (7 Dec 2026), so
      // that the payroll CSV could run the SAME arithmetic and not merely the
      // same row predicate -- see the last test in this file. Lifted rather
      // than stubbed for the reason every other helper here is: a stub would
      // keep this green while the real figures drifted.
      "payWeekRows",
      // The warning about hours paid twice (a675), lifted for the same reason.
      "blankWorkerId", "shiftState", "overlapsAmong", "countPaidTwice",
      "renderOtReadNote", "renderPay"].map(grabFn),
  ].join("\n\n");
  const fn = new Function("times", "employees", "d", "$", "esc", "money", "ot", "tr", "jobs", "runs",
    "timesInWholeWeeks", "dateLocale", "timeFilter", "timeRangeBounds",
    code + "\nrenderPay(ot);\nreturn $('payWeekRows').innerHTML;");
  return fn(shifts, [{ sync_id: "e1", name: "Alex" }],
    (s) => (s ? new Date(s) : null), $, (s) => String(s ?? ""),
    (n) => "$" + Number(n).toFixed(2), { otAfter: 40, otMult: 1.5 },
    (k) => k, [], [], () => shifts, () => "en-US", { range: "all", who: "", job: "" }, () => ({ from: null, to: null }));
}

const shift = (startIso, hours, rate, extra = {}) => ({
  employee_sync_id: "e1", started_at: startIso, hourly_rate: rate,
  ended_at: new Date(new Date(startIso).getTime() + hours * 3600000).toISOString(),
  ...extra,
});

test("a signed-off week is paid: 46 hours at $20 renders $980 with the overtime premium", () => {
  const ok = { approved_at: "2026-09-14T00:00:00.000Z" };
  const rows = renderPayRows([
    shift("2026-09-07T08:00:00.000Z", 30, 20, ok),
    shift("2026-09-10T08:00:00.000Z", 16, 20, ok),
  ]);
  assert.match(rows, /\$980\.00/, `the approved week did not render its pay: ${rows}`);
});

test("the SAME week with nobody's sign-off renders no pay row at all", () => {
  const rows = renderPayRows([
    shift("2026-09-07T08:00:00.000Z", 30, 20),
    shift("2026-09-10T08:00:00.000Z", 16, 20),
  ]);
  assert.equal(rows, "",
    `the Pay tab still pays a week nobody signed off -- this is the $980 the bug reported: ${rows}`);
});

test("a shift that was TURNED DOWN renders no pay row -- the reported bug", () => {
  const rows = renderPayRows([
    shift("2026-09-07T08:00:00.000Z", 30, 20, { rejected_at: "2026-09-14T00:00:00.000Z" }),
  ]);
  assert.equal(rows, "", `the Pay tab is paying a rejected shift: ${rows}`);
});

test("an approved shift beside a rejected one pays only the approved hours", () => {
  const rows = renderPayRows([
    shift("2026-09-07T08:00:00.000Z", 10, 20, { approved_at: "2026-09-14T00:00:00.000Z" }),
    shift("2026-09-09T08:00:00.000Z", 10, 20, { rejected_at: "2026-09-14T00:00:00.000Z" }),
  ]);
  // 10 hours at $20, not 20 hours at $20.
  assert.match(rows, /\$200\.00/, `the week did not pay the approved ten hours: ${rows}`);
  assert.doesNotMatch(rows, /\$400\.00/, `the rejected ten hours were paid too: ${rows}`);
});

/* This test used to be titled "...name the same predicate, so they cannot
   disagree", and the second half of that was false. Naming the same predicate
   made the two surfaces select the same ROWS; they then did DIFFERENT
   arithmetic on them. Until 7 Dec 2026 the export multiplied clock hours by
   the hourly rate -- no overtime premium, no unpaid-break deduction, and no
   per-foot pay at all, so a PER_FOOT crew member's 200 ft week left the file
   as $0.00 in a column headed "Pay". This test was green throughout, because
   what it checked was true and what its title claimed was not.
   Both halves are now asserted. The money itself is compared, by running both
   callers, in tests/a250-one-pay-arithmetic.test.mjs.
   The end landmark is $('payWeekEmpty') rather than `const buckets`: the
   buckets moved into payWeekRows, which sits ABOVE renderPay, so the old
   anchor silently widened this region to the next `const buckets` anywhere
   further down the page. */
test("the two surfaces share the predicate AND the arithmetic, so they cannot disagree", () => {
  const pay = stripComments(region("function renderPay(ot)", "$('payWeekEmpty')"));
  const csv = stripComments(region("$('exportPayroll').addEventListener", "downloadCsv('payroll.csv'"));
  assert.match(pay, /isPayableShift\s*\(\s*t\s*\)/, "the Pay tab does not ask isPayableShift(t)");
  assert.match(csv, /isPayableShift\s*\(\s*t\s*\)/, "the export does not ask isPayableShift(t)");
  assert.match(pay, /payWeekRows\s*\(/, "the Pay tab has its own arithmetic again");
  assert.match(csv, /payWeekRows\s*\(/, "the export has its own arithmetic again");
});
