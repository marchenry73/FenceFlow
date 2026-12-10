// a290 -- THE OFFICE'S HOURS READ IN THE OFFICE'S NUMBER STYLE.
//
//   node --test tests/a290-office-hours-read-in-the-office-number-style.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html wrote every clocked-hours figure
// with toFixed(), so a French office read "7.5h" on the Schedule, "12.0 h"
// in Reports and "38.25" on a timesheet, under labels in French, where the
// decimal is a comma ("7,5 h"). The figures are now drawn through one helper,
// fmtHrs(v, digits), which follows the office language: US English, US
// Spanish (decimal point, like the dollar amounts beside it) and Canadian
// French (decimal comma). CSV columns deliberately keep toFixed(): a
// spreadsheet wants "7.50", not "7,50".
//
// WHAT IT CHECKS.
//   1. fmtHrs, run for real, gives each language's style, fixed decimals,
//      grouped thousands, 0 for junk, and English for an unknown language.
//   2. No on-screen hours figure is still built as toFixed(n) + 'h' / ' h'
//      (fmtDuration, a waited-for duration with an English 'd', is the one
//      named exception, logged in NIGHT_SHIFT.md).
//   3. The Schedule, Reports and Business report sites read through fmtHrs,
//      and the labour table's CSV still writes plain toFixed(2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function line(startsWith) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf(";\n", i) + 1);
}

function fmtHrsIn(LANG) {
  const src = line("const HRS_LOCALE =") + "\n" + line("const fmtHrs =");
  const ctx = { LANG };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.fmtHrs = fmtHrs;", ctx);
  return ctx.fmtHrs;
}

// French groups with a narrow no-break space; compare with plain spaces.
const plain = (s) => s.replace(/[  ]/g, " ");

test("fmtHrs reads each office language's number style", () => {
  const en = fmtHrsIn("en"), es = fmtHrsIn("es"), fr = fmtHrsIn("fr");
  assert.equal(en(7.5), "7.5");
  assert.equal(es(7.5), "7.5", "Spanish is US Spanish: a decimal point, like the money");
  assert.equal(fr(7.5), "7,5", "French reads a decimal comma");
  assert.equal(en(8), "8.0", "one decimal by default, even when whole");
  assert.equal(fr(38.25, 2), "38,25");
  assert.equal(en(12.4, 0), "12");
  assert.equal(en(1234.5), "1,234.5");
  assert.equal(plain(fr(1234.5)), "1 234,5");
  assert.equal(en(null), "0.0");
  assert.equal(en(undefined, 2), "0.00");
  assert.equal(en(NaN), "0.0");
  assert.equal(en("3.25", 2), "3.25", "a numeric string from the database still reads");
  assert.equal(fmtHrsIn("de")(7.5), "7.5", "an unknown language falls back to US English");
});

test("no on-screen hours figure is built with toFixed() any more", () => {
  const lines = html.split("\n");
  const bad = [];
  lines.forEach((l, i) => {
    if (/toFixed\(\d\)\s*\}?\s*\+?\s*['"`]?\s?h\b/.test(l) && !/^\s*return hours < 24 \?/.test(l)) {
      bad.push(`${i + 1}: ${l.trim()}`);
    }
  });
  assert.deepEqual(bad, [], "hours still formatted with toFixed():\n" + bad.join("\n"));
});

test("the Schedule, Reports and Business report read hours through fmtHrs", () => {
  assert.match(html, /'<div><b>'\+fmtHrs\(monthHours,0\)\+' h<\/b>/, "Schedule summary");
  assert.match(html, /'<span class="hrs">'\+fmtHrs\(hrs\)\+'h<\/span>'/, "Schedule day chip");
  assert.match(html, /function bizHrs\(v\)\{ return fmtHrs\(v\) \+ ' h'; \}/, "Business report");
  assert.match(html, /day \+ ': ' \+ fmtHrs\(e\.hours, 2\) \+ 'h'/, "timesheet day list");
  assert.match(html, /<div class="n">\$\{fmtHrs\(hours, 0\)\}<\/div>/, "Reports hero tile");
  assert.match(html, /html: r => fmtHrs\(r\.hours\), csv: r => r\.hours\.toFixed\(2\)/,
    "labour table: people read fmtHrs, the CSV keeps a plain number");
  assert.match(html, /value: fmtHrs\(H\.hours\), csv: H\.hours\.toFixed\(2\)/, "hours tile and its CSV");
  assert.doesNotMatch(html, /: '0\.0', csv: r => r\.overtimeH/, "a zero overtime cell is not a fixed '0.0'");
});
