// A190 -- THE PHONE PAYS FOR THE UNPAID BREAK. THE OFFICE DOES NOT.
//
// Raised by the owner on five separate dates, and the symptom was always the
// same sentence: the crew member's phone said 8.0 hours and the office paid
// 7.5. Both numbers were computed from the same row. Only one of them
// subtracted the break the crew member had recorded themselves.
//
//   office (website/dashboard.html):
//     breakRecorded(t) = t.break_minutes !== null && !== undefined
//     breakHoursOf(t)  = breakRecorded(t) ? t.break_minutes/60 : 0
//     paidHoursOf(t)   = Math.max(0, hoursOf(t) - breakHoursOf(t))
//
//   phone (Entities.kt), before this task:
//     payableHours = if (isApproved) hours else 0.0        // raw clock time
//
// TimeEntry declared breakMinutes and hasRecordedBreak and NOTHING in
// app/src/main/java read either one on a pay path -- only the sync
// serialisation, which carried the column faithfully to a server whose own
// pay math then subtracted it. The column worked. The phone never asked.
//
// Three things have to hold, and each is a separate way of getting it wrong:
//
//   1. The break is subtracted at all.
//   2. It is subtracted ONLY when a break was actually recorded. breakMinutes
//      is nullable with no default because null means "nobody recorded a
//      break", not "a break of zero minutes was taken" -- every shift in the
//      database from before the column existed is null. A `breakMinutes ?: 0`
//      is the Kotlin spelling of the `||0` the office's two helper functions
//      exist to keep out of its own call sites.
//   3. The result is floored at zero. A corrected end time, or a break typed
//      in by hand that is longer than the shift, must not produce NEGATIVE
//      hours -- which in a summed figure would quietly subtract from somebody
//      else's pay.
//
// This is a check on the SOURCE, like tests/a125 and tests/a124: the property
// is a Kotlin getter and node cannot call it. But the RULE is pure
// arithmetic, so it is also ported here and run against vectors -- including
// the office's own function, extracted from dashboard.html and executed, so
// the two engines are compared rather than both being compared to my
// description of them.
//
// Run: node --test tests/a190-the-break-the-phone-pays-for.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const ENTITIES = read("app/src/main/java/com/fenceestimator/app/data/Entities.kt");
const DASH = read("website/dashboard.html");
const REVIEW = read("app/src/main/java/com/fenceestimator/app/ui/crew/TimeApprovalScreen.kt");

/** Comments out. A sentence describing a rule is not the rule. */
const code = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1 ");

const ENTITIES_CODE = code(ENTITIES);

/** The TimeEntry class body -- its `) {` to the end of the file's next @Entity. */
function timeEntryBody() {
  const at = ENTITIES_CODE.indexOf("val payableHours");
  assert.ok(at > 0, "payableHours is gone from Entities.kt -- re-read this file");
  const start = ENTITIES_CODE.lastIndexOf("val isRunning: Boolean", at);
  const end = ENTITIES_CODE.indexOf("@Entity(tableName = \"employees\")", at);
  assert.ok(start > 0 && end > start, "could not bound the TimeEntry class body");
  return ENTITIES_CODE.slice(start, end);
}

test("POSITIVE CONTROL: the three properties and the office's rule are all found", () => {
  // Without this, every assertion below passes the moment a name is renamed
  // or a path goes stale.
  assert.match(ENTITIES_CODE, /val payableHours: Double/, "payableHours is gone");
  assert.match(ENTITIES_CODE, /val laborCost: Double/, "laborCost is gone");
  assert.match(ENTITIES_CODE, /val claimedCost: Double/, "claimedCost is gone");
  assert.match(ENTITIES_CODE, /val hasRecordedBreak: Boolean get\(\) = breakMinutes != null/,
    "hasRecordedBreak no longer reads `breakMinutes != null`");
  assert.match(ENTITIES_CODE, /val breakMinutes: Int\? = null/,
    "breakMinutes is no longer a nullable Int with no default -- the whole null/zero distinction rests on that");
  assert.match(DASH, /function paidHoursOf\(t\)\{/, "the office's paidHoursOf is gone");
  assert.ok(ENTITIES.length > 50000, `Entities.kt read ${ENTITIES.length} chars -- check the path`);
});

// -------------------------------------------------------------------------
// 1. THE PHONE SUBTRACTS THE BREAK
// -------------------------------------------------------------------------

test("payableHours subtracts the recorded break, floored at zero", () => {
  const body = timeEntryBody();
  // The old expression, by name. This is the thing that shipped and the thing
  // the owner was reporting; naming it means a revert cannot read as a pass.
  assert.ok(!/val payableHours: Double get\(\) = if \(isApproved\) hours else 0\.0/.test(body),
    "payableHours is back to `if (isApproved) hours else 0.0` -- raw clock time, " +
    "so the phone pays for the unpaid break again and disagrees with the office");
  // The getter reads the break-subtracted figure, not `hours`.
  const getter = body.slice(body.indexOf("val payableHours"), body.indexOf("val laborCost"));
  assert.ok(getter.length > 20, "could not read the payableHours getter");
  assert.match(getter, /isApproved/,
    "payableHours no longer gates on approval -- unapproved time would count as pay");
  assert.match(getter, /paidHours/,
    "payableHours does not read the break-subtracted paidHours figure");
  assert.ok(!/\bhours\b(?!\w)/.test(getter.replace(/paidHours/g, "")),
    "payableHours still reads raw `hours` somewhere: that is the clock, break included");
});

test("the break-subtracted figure is floored at zero and asks hasRecordedBreak", () => {
  const body = timeEntryBody();
  const paid = body.slice(body.indexOf("val paidHours"), body.indexOf("val payableHours"));
  assert.ok(paid.length > 20,
    "there is no paidHours property: the office's paidHoursOf has no counterpart on the phone");
  assert.match(paid, /coerceAtLeast\(0\.0\)/,
    "paidHours is not floored at zero -- a break longer than the shift would make negative hours " +
    "that subtract from somebody else's pay in a summed figure");
  // The break itself, and the null/zero distinction.
  const brk = body.slice(body.indexOf("val breakHours"), body.indexOf("val paidHours"));
  assert.ok(brk.length > 20, "there is no breakHours property (the office's breakHoursOf)");
  assert.match(brk, /hasRecordedBreak/,
    "breakHours does not ask hasRecordedBreak: a null breakMinutes would be read as a break of zero");
});

test("no pay path spells `breakMinutes ?: 0` -- that is the `||0` this exists to prevent", () => {
  const body = timeEntryBody();
  // Allowed ONLY inside breakHours, which has already asked hasRecordedBreak,
  // and only because Kotlin needs the smart-cast spelled out.
  const outside = body
    .replace(/val breakHours: Double[\s\S]*?\n(?=\s*(val|fun|\}))/, " ");
  assert.ok(!/breakMinutes\s*\?:\s*0/.test(outside),
    "`breakMinutes ?: 0` appears outside breakHours: a shift nobody recorded a break on " +
    "is now asserting that no break was taken");
});

// -------------------------------------------------------------------------
// 2. COST FOLLOWS HOURS, BOTH WAYS
// -------------------------------------------------------------------------

test("laborCost is payableHours x rate -- it inherits the subtraction, it does not repeat it", () => {
  const body = timeEntryBody();
  assert.match(body, /val laborCost: Double get\(\) = payableHours \* hourlyRate/,
    "laborCost no longer derives from payableHours: job cost and pay can now disagree");
});

test("claimedCost -- the reviewer's figure -- is break-subtracted too", () => {
  const body = timeEntryBody();
  // DELIBERATE, and the reason is in the comment on the property: claimedCost
  // is a PREDICTION of laborCost, shown to the person deciding whether to
  // approve. A prediction that does not match what approving actually pays is
  // a figure that misleads the only person who can catch the mistake. The
  // office's own time table shows every shift, approved or not, at
  // paidHoursOf(t) * rate.
  assert.ok(!/val claimedCost: Double get\(\) = hours \* hourlyRate/.test(body),
    "claimedCost is back to raw `hours * hourlyRate`: the reviewer is shown a figure " +
    "higher than what approving will actually pay");
  // Both halves of the figure, in one pattern. It reads paidHours, so the
  // break is already off the reviewer's prediction; and it is 0 for a
  // rejected shift, because a shift the reviewer has just refused is not
  // worth money and a screen that goes on pricing it invites the reviewer to
  // reconsider a decision they already made.
  assert.match(body, /val claimedCost: Double get\(\) = if \(isRejected\) 0\.0 else paidHours \* hourlyRate/,
    "claimedCost no longer reads paidHours, or no longer excludes a rejected shift");
});

test("the HOURS the reviewer sees stay raw, so the break is visible as the gap", () => {
  // The office does exactly this: its hours column is hoursOf(t) and its money
  // column is paidHoursOf(t) * rate, with the break minutes printed underneath.
  // Subtracting in both would hide the break in both and a crew member could no
  // longer see what was taken off.
  // 15 Dec 2026: the word "hours" moved to a string resource so the row can be
  // read in Spanish and French. The figure in it is pinned as before.
  assert.match(code(REVIEW), /R\.string\.time_hours_amount, "%\.2f"\.format\(entry\.hours\)\)/,
    "the review row no longer shows the raw clock hours: the break is now invisible on both figures");
  for (const lang of ["values", "values-es", "values-fr"]) {
    assert.match(read(`app/src/main/res/${lang}/strings_shift_review.xml`),
      /<string name="time_hours_amount">%1\$s \p{L}+<\/string>/u,
      `${lang}: the hours line no longer prints the figure it is given`);
  }
  assert.match(code(REVIEW), /Money\.format\(entry\.claimedCost\)/,
    "the review row no longer shows claimedCost");
});

test("the review DIALOG prices the shift by the same rule as the row", () => {
  // It multiplied the corrected clock hours by the rate, so a shift with a
  // 30 minute break read $187.50 on the card and $200.00 beside Approve.
  assert.match(code(REVIEW), /Money\.format\(corrected\.claimedCost\)/,
    "the dialog no longer prices the corrected shift with claimedCost");
  assert.doesNotMatch(code(REVIEW), /\*\s*entry\.hourlyRate/,
    "the review screen multiplies by the rate itself: the break is paid for again");
});

// -------------------------------------------------------------------------
// 3. THE RULE ITSELF, RUN AGAINST THE OFFICE'S OWN FUNCTION
// -------------------------------------------------------------------------

/** The office's rule, lifted out of dashboard.html and executed. */
function officePaidHours() {
  const grab = (name) => {
    const m = DASH.match(new RegExp(`function ${name}\\(t\\)\\{[\\s\\S]*?\\n?\\}`));
    assert.ok(m, `could not extract ${name} from dashboard.html`);
    return m[0];
  };
  const src = [
    "const d = (v) => new Date(v);",
    grab("hoursOf"),
    grab("breakRecorded"),
    grab("breakHoursOf"),
    grab("paidHoursOf"),
    "return paidHoursOf;",
  ].join("\n");
  return new Function(src)();
}

/**
 * The phone's rule, ported from the Kotlin. Kept deliberately literal so a
 * reader can hold it against the getter.
 */
const phone = (v) => {
  const hours = Math.max(0, (v.endedAt - v.startedAt)) / 3_600_000;
  const hasRecordedBreak = v.breakMinutes !== null && v.breakMinutes !== undefined;
  const breakHours = hasRecordedBreak ? v.breakMinutes / 60 : 0;
  const paidHours = Math.max(0, hours - breakHours);
  return {
    hours,
    paidHours,
    payableHours: v.approved ? paidHours : 0,
    laborCost: (v.approved ? paidHours : 0) * v.rate,
    claimedCost: paidHours * v.rate,
  };
};

const START = 1_700_000_000_000;
const H = 3_600_000;
const VECTORS = [
  // The shift the owner kept reporting.
  { name: "8h clock, 30m break", hours: 8, breakMinutes: 30, rate: 25, want: 7.5, wantPay: 187.5 },
  // No break recorded -- null, which is almost every historical row.
  { name: "8h clock, no break recorded", hours: 8, breakMinutes: null, rate: 25, want: 8, wantPay: 200 },
  // A break of zero recorded ON PURPOSE. Same arithmetic as null here, but a
  // different claim, and the pair is what keeps `?: 0` from looking harmless.
  { name: "8h clock, 0m break recorded", hours: 8, breakMinutes: 0, rate: 25, want: 8, wantPay: 200 },
  { name: "8h clock, 60m break", hours: 8, breakMinutes: 60, rate: 25, want: 7, wantPay: 175 },
  // The floor. A break longer than the shift -- a hand-entered figure on a
  // shift whose end time was later corrected downwards.
  { name: "1h clock, 90m break", hours: 1, breakMinutes: 90, rate: 25, want: 0, wantPay: 0 },
  { name: "0h clock, 30m break", hours: 0, breakMinutes: 30, rate: 25, want: 0, wantPay: 0 },
  // On the edge exactly.
  { name: "1h clock, 60m break", hours: 1, breakMinutes: 60, rate: 25, want: 0, wantPay: 0 },
  // A long day with a long break, and an odd rate that would show a rounding slip.
  { name: "11.25h clock, 45m break", hours: 11.25, breakMinutes: 45, rate: 23.5, want: 10.5, wantPay: 246.75 },
];

test("the phone's rule and the OFFICE's own function agree on every vector", () => {
  const office = officePaidHours();
  for (const v of VECTORS) {
    const row = {
      startedAt: START,
      endedAt: START + v.hours * H,
      breakMinutes: v.breakMinutes,
      rate: v.rate,
      approved: true,
    };
    const them = office({
      started_at: START,
      ended_at: START + v.hours * H,
      break_minutes: v.breakMinutes,
    });
    const us = phone(row);
    assert.ok(Math.abs(them - v.want) < 1e-9,
      `the OFFICE pays ${them} h for "${v.name}", not the ${v.want} h this test expects ` +
      `-- dashboard.html changed and this test is now pinning the wrong rule`);
    assert.ok(Math.abs(us.payableHours - them) < 1e-9,
      `"${v.name}": the phone pays ${us.payableHours} h and the office pays ${them} h`);
    assert.ok(Math.abs(us.laborCost - v.wantPay) < 1e-6,
      `"${v.name}": the phone's laborCost is ${us.laborCost}, expected ${v.wantPay}`);
  }
});

test("unapproved time is still worth nothing, break or no break", () => {
  // The half of payableHours that was already right, pinned so the fix does
  // not take it out: a job cost built on hours nobody has checked reads as
  // fact on the reports screen.
  const row = { startedAt: START, endedAt: START + 8 * H, breakMinutes: 30, rate: 25, approved: false };
  const us = phone(row);
  assert.equal(us.payableHours, 0, "unapproved hours became payable");
  assert.equal(us.laborCost, 0, "unapproved hours became job cost");
  // But the reviewer still sees a real figure, or they decide blind -- and it
  // is the break-subtracted one, because that is what approving will pay.
  assert.equal(us.claimedCost, 187.5, "the reviewer's figure is not the one approving would pay");
});

test("CANARY: the old raw-hours rule is detected, both ways", () => {
  // If this cannot spot the bug that shipped, nothing above is a check.
  const broken = (v) => {
    const hours = Math.max(0, v.endedAt - v.startedAt) / 3_600_000;
    return v.approved ? hours : 0;
  };
  const row = { startedAt: START, endedAt: START + 8 * H, breakMinutes: 30, rate: 25, approved: true };
  assert.equal(broken(row), 8, "THE CANARY DID NOT FIRE: the shipped rule no longer pays 8.0 h");
  assert.notEqual(broken(row), phone(row).payableHours,
    "THE CANARY DID NOT FIRE: raw clock hours read the same as break-subtracted hours");

  // And the OTHER way to get it wrong: `breakMinutes ?: 0`, which pays the
  // same as the fix on this row and silently reclassifies every historical
  // shift as "no break was taken".
  const nullCoalesced = (v) => {
    const hours = Math.max(0, v.endedAt - v.startedAt) / 3_600_000;
    return Math.max(0, hours - (v.breakMinutes ?? 0) / 60);
  };
  const noBreak = { startedAt: START, endedAt: START + 8 * H, breakMinutes: null, rate: 25, approved: true };
  assert.equal(nullCoalesced(noBreak), 8,
    "THE CANARY DID NOT FIRE: `?: 0` happens to differ from the fix on a null row, " +
    "so the two spellings are distinguishable by arithmetic after all -- re-read this check");
  assert.equal(phone(noBreak).payableHours, 8,
    "a shift with no break recorded is no longer paid its full clock hours");
  // The two are arithmetically identical, which is exactly why the structural
  // check above (no `breakMinutes ?: 0` outside breakHours) has to exist.
});
