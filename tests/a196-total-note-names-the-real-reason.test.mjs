// A196 -- the office must not tell him the total is "rounded up to the next
// $10". It stopped being true on 1 Oct 2026 and he has reported it twice.
//
// Run with:  node --test tests/a196-total-note-names-the-real-reason.test.mjs
//
// "It still says the total is rounded up to the next $10." -- CHECK_LIST_2026-10-05
// and again in CHECK_LIST_FROM_1.578.
//
// THE TRUTH, in both engines: grandTotal = roundToCents(max(afterDiscount,
// minimumJobCharge)) -- EstimateEngine.kt ~1941 and
// supabase/functions/_shared/pricing/totals.ts ~238. There is no ceil(/10)*10
// anywhere. So when the office breakdown's column does not add up to the
// bottom line, it is because of ONE of exactly two things:
//
//   1. the MINIMUM JOB CHARGE lifted the total above the lines, or
//   2. the cent rounding every line already carries.
//
// The note printed the first explanation for both and named a $10 step that
// does not exist. Two keys now, chosen by which it actually was.
//
// Source checks: the page is not executed. The branch itself IS executed --
// lifted out and run against vectors -- so the two notes cannot swap places.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tlLangText } from "./a27-pricelist-lib.mjs";

const src = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");

function region(from, to) {
  const i = src.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return src.slice(i, j);
}

/* Comments stripped before every must-not-contain assertion below. A check
   that matches the explanation written beside the fix, instead of the code,
   passes on a file that was never fixed -- and this repo has shipped one. */
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");

const LIVE = stripComments(src);

test("the comment stripper did not eat the live code it is meant to leave", () => {
  // Without this, every must-not-contain below would pass on an empty string.
  assert.match(LIVE, /function applyStaticText\(\) \{/, "stripComments destroyed live code");
  assert.match(LIVE, /opMinChargeNote/, "stripComments removed the key it must see");
});

/* The translation table comes from the shared lib, which knows where it lives:
   it moved out of this page into website/js/i18n/<lang>.mjs so a browser
   downloads only the language in use.  A slice that looked for `const TL = {`
   HERE would find nothing, and a check that reads nothing passes. */
const TABLES = {
  en: tlLangText("en"),
  es: tlLangText("es"),
  fr: tlLangText("fr"),
};

const valueOf = (table, key) => {
  const m = table.match(new RegExp(`\\b${key}:'((?:[^'\\\\]|\\\\.)*)'`));
  return m ? m[1] : null;
};

// ====================================================== the stale sentence ===

test("the $10 step is gone from the page, in every language", () => {
  for (const [re, what] of [
    [/next \$10/, "English: the next $10"],
    [/decena de d[oó]lares/i, "Spanish: la siguiente decena de dolares"],
    [/dizaine de dollars/i, "French: la dizaine de dollars superieure"],
    [/rounded up from/i, "English: 'rounded up from'"],
  ]) {
    assert.doesNotMatch(LIVE, re, `${what} still appears in live office code`);
  }
});

test("the old key is gone outright, not left behind unused", () => {
  assert.doesNotMatch(LIVE, /opRoundedUpNote/,
    "opRoundedUpNote is still in the page -- a key named for a rule that does not exist invites being printed again");
});

// ========================================================= the two new keys ===

for (const key of ["opMinChargeNote", "opCentRoundingNote"]) {
  test(`every language defines ${key}`, () => {
    for (const lang of ["en", "es", "fr"]) {
      const v = valueOf(TABLES[lang], key);
      assert.ok(v, `${lang}.${key} is missing, so ${lang} silently falls back to English`);
      assert.ok(v.length > 20, `${lang}.${key} is a stub: ${JSON.stringify(v)}`);
    }
  });

  test(`${key} takes the same number of %s in all three languages`, () => {
    const counts = Object.fromEntries(["en", "es", "fr"].map((l) =>
      [l, (valueOf(TABLES[l], key) || "").split("%s").length - 1]));
    assert.ok(counts.en >= 1, `${key} lost its %s placeholder entirely`);
    assert.equal(counts.es, counts.en,
      `es takes ${counts.es} placeholders and en takes ${counts.en}; a figure would print in the wrong place or not at all`);
    assert.equal(counts.fr, counts.en,
      `fr takes ${counts.fr} placeholders and en takes ${counts.en}`);
  });
}

test("the minimum-charge note names the minimum job charge, and the cent note names the cent", () => {
  assert.match(valueOf(TABLES.en, "opMinChargeNote") || "", /minimum/i,
    "the note that fires when the floor lifted the total does not mention the minimum charge");
  assert.match(valueOf(TABLES.en, "opCentRoundingNote") || "", /cent/i,
    "the note that fires on cent rounding does not mention the cent");
  // ...and neither claims the other's cause.
  assert.doesNotMatch(valueOf(TABLES.en, "opCentRoundingNote") || "", /minimum/i,
    "the cent-rounding note blames the minimum charge, which is what the owner reported");
});

// ============================================================== the branch ===

test("the stale comment above the branch is gone", () => {
  const c = region("const depositAsked = (job &&", "const beforeRounding =");
  assert.doesNotMatch(c, /rounded UP to the next ten/,
    "the comment still explains a $10 step that no engine performs");
});

/** The live branch, lifted out and made runnable. */
function branch() {
  const code = region("const beforeRounding = (subtotal||0)", "\n  return `");
  assert.match(code, /opMinChargeNote/, "the branch never reaches the minimum-charge note");
  assert.match(code, /opCentRoundingNote/, "the branch never reaches the cent-rounding note");
  // tr() returns the key, so the vectors below assert WHICH note fired.
  return new Function("subtotal", "totals", "job",
    `const esc = s => s; const money = n => '$' + Number(n||0).toFixed(2);
     const tr = (k) => k;
     ${code}
     return roundingNote;`);
}

test("the branch picks the minimum job charge when the floor is what lifted the total", () => {
  const run = branch();
  // Lines come to $150; the company's floor is $200; the engine charges $200.
  const note = run(150, { grand_total: 200, markup_amount: 0, discount_amount: 0 },
    { minimum_job_charge: 200 });
  assert.match(note, /opMinChargeNote/,
    `a job floored at its $200 minimum printed: ${note}`);
});

test("the branch picks the cent note when the difference is only rounding", () => {
  const run = branch();
  // Lines come to $1,111.12; the total is $1,111.13. No floor involved.
  // (A cent, not a tenth of one: a sub-half-cent gap prints no note at all,
  // which is the third outcome and has its own vector below.)
  const note = run(1111.12, { grand_total: 1111.13, markup_amount: 0, discount_amount: 0 },
    { minimum_job_charge: 200 });
  assert.match(note, /opCentRoundingNote/,
    `a two-tenths-of-a-cent difference printed: ${note}`);
  assert.doesNotMatch(note, /opMinChargeNote/,
    "cent rounding is still reported as the minimum job charge -- the same wrong reason, in a new sentence");
});

test("a floor that was NOT reached is not blamed", () => {
  const run = branch();
  // A $4,000 job at a company with a $200 floor, out by a cent.
  const note = run(4000.01, { grand_total: 4000, markup_amount: 0, discount_amount: 0 },
    { minimum_job_charge: 200 });
  assert.match(note, /opCentRoundingNote/, `printed: ${note}`);
});

test("a column that adds up prints nothing at all", () => {
  const run = branch();
  const note = run(1000, { grand_total: 1000, markup_amount: 0, discount_amount: 0 },
    { minimum_job_charge: 200 });
  assert.equal(note, "", `an exact column printed a note anyway: ${note}`);
});

test("a company with no minimum set can never be told the minimum did it", () => {
  const run = branch();
  const note = run(150, { grand_total: 150.01, markup_amount: 0, discount_amount: 0 },
    { minimum_job_charge: 0 });
  assert.match(note, /opCentRoundingNote/, `printed: ${note}`);
});
