// a291 -- THE OFFICE'S FEET READ IN THE OFFICE'S NUMBER STYLE AND UNIT WORD.
//
//   node --test tests/a291-office-feet-read-in-the-office-number-style.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html wrote feet figures with a bare
// toLocaleString(), which follows the BROWSER's locale, not the office's
// language: one French office read "1,234" on one laptop and "1 234" on
// another. The Business report also glued on an English " ft" ("1,234 ft"
// under French labels) where the satellite overlay already says "pies" / "pi"
// through tr('satFt'). Feet now go through two helpers beside fmtHrs:
// fmtFeet(v) (whole feet, office number style) and fmtFt(v) (the same plus
// the language's unit word, via satFt). CSV columns keep toFixed(1).
//
// WHAT IT CHECKS.
//   1. fmtFeet / fmtFt, run for real, in en/es/fr (grouping, rounding, junk),
//      and they don't depend on the browser's default locale.
//   2. No feet figure is built from a bare toLocaleString() or + ' ft' any more
//      in the Business report and the satellite overlay.
//   3. The key sites read through the helpers, and the CSVs keep toFixed(1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const lang = {};
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

function line(startsWith) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf(";\n", i) + 1);
}

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = (lang[c] || lang.en)[key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

function helpersIn(LANG) {
  const src = ["const HRS_LOCALE =", "const fmtHrs =", "const fmtFeet =", "const fmtFt ="].map(line).join("\n");
  const ctx = { LANG, tr: trFor(LANG) };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.fmtFeet = fmtFeet; this.fmtFt = fmtFt;", ctx);
  return ctx;
}

// French groups with a narrow no-break space; compare with plain spaces.
const plain = (s) => s.replace(/[  ]/g, " ");

test("fmtFeet / fmtFt read each office language's style and unit word", () => {
  const en = helpersIn("en"), es = helpersIn("es"), fr = helpersIn("fr");
  assert.equal(en.fmtFeet(1234.4), "1,234");
  assert.equal(en.fmtFeet(1234.5), "1,235", "rounded to whole feet");
  assert.equal(es.fmtFeet(1234), "1,234", "Spanish is US Spanish, like the money beside it");
  assert.equal(plain(fr.fmtFeet(1234)), "1 234", "French groups with a space");
  assert.equal(en.fmtFeet(null), "0");
  assert.equal(en.fmtFeet("88.6"), "89", "a numeric string from the database still reads");
  assert.equal(en.fmtFeet(NaN), "0");
  assert.equal(en.fmtFt(1234), "1,234 ft");
  assert.equal(es.fmtFt(1234), "1,234 pies");
  assert.equal(plain(fr.fmtFt(1234)), "1 234 pi");
  assert.equal(helpersIn("de").fmtFt(1234), "1,234 ft", "an unknown language falls back to English");
});

test("no feet figure follows the browser's locale or an English ' ft' any more", () => {
  const bad = [];
  html.split("\n").forEach((l, i) => {
    if (/feet\)?\.toLocaleString\(\)|toLocaleString\(\)\s*\+\s*' ft'|Math\.round\((ft|total|legFt|totalFt)\)/.test(l)) {
      bad.push(`${i + 1}: ${l.trim()}`);
    }
  });
  assert.deepEqual(bad, [], "feet still formatted by the browser's locale:\n" + bad.join("\n"));
});

test("the Business report and the satellite overlay read feet through the helpers", () => {
  assert.match(html, /tr\('bizSubFeet', fmtFeet\(H\.feet\)\)/, "won-jobs tile");
  assert.match(html, /barsH\('bizTypeChart', chartRows, seeMoney \? money : fmtFt\)/, "fence types chart");
  assert.match(html, /value: fmtFt\(r\.feet\),/, "fence type explain panel");
  const cols = html.match(/html: r => fmtFeet\(r\.feet\), csv: r => r\.feet\.toFixed\(1\)/g) || [];
  assert.equal(cols.length, 2, "both Feet columns read fmtFeet, and their CSVs keep a plain number");
  assert.match(html, /sub: fmtFt\(r\.feet\) \+ ' · ' \+ bizHrs\(r\.act\)/, "feet-per-hour rows");
  assert.match(html, /hve\.feetPerHour == null \? '—' : fmtHrs\(hve\.feetPerHour\)/, "feet-per-hour tile");
  assert.match(html, /\$\('satTotal'\)\.textContent = fmtFt\(total\);/, "satellite total");
  assert.match(html, /tr\('satNextLeg', fmtFeet\(legFt\), fmtFeet\(totalFt\)\)/, "satellite next-leg line");
});
