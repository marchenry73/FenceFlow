// a314 -- THE OFFICE'S DATES READ IN THE OFFICE'S LANGUAGE.
//
//   node --test tests/a314-office-dates-read-in-the-office-language.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html wrote about sixty dates with a bare
// toLocaleDateString() / toLocaleString() / toLocaleTimeString(), which follow
// the BROWSER's locale, and a dozen more with bare LANG ("es" alone is Spain's
// 24-hour clock, "fr" alone is France's). So a Spanish office on an English
// laptop read "12/1/2026" beside "pedido el", the withdrawn-approval rows used
// one locale and their "told on" date another, and the same office read
// differently on two laptops. Hours and feet already followed the office
// (HRS_LOCALE: en-US / es-US / fr-CA); dates now do too, through dateLocale().
//
// WHAT IT CHECKS.
//   1. dateLocale() is the HRS_LOCALE entry for LANG, read at call time.
//   2. No on-screen date is formatted with the browser's locale or bare LANG.
//      CSV columns are the one exception, by name: a file someone imports
//      keeps the format it has always had.
//   3. Positive control: the scanner flags the old forms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");

function line(from) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  return html.slice(i, html.indexOf("\n", i));
}

test("dateLocale follows LANG at call time", () => {
  const ctx = { LANG: "en" };
  vm.createContext(ctx);
  vm.runInContext(line("const HRS_LOCALE =") + "\n" + line("const dateLocale =") + "\nthis.f = dateLocale;", ctx);
  assert.equal(ctx.f(), "en-US");
  ctx.LANG = "es"; assert.equal(ctx.f(), "es-US");
  ctx.LANG = "fr"; assert.equal(ctx.f(), "fr-CA");
  ctx.LANG = "xx"; assert.equal(ctx.f(), "en-US", "an unknown language falls back to English");
});

// A call is on a date when its receiver is d(...), new Date(...), or a name
// the page uses for dates. Number toLocaleString() (scores, counts) is not
// this test's business.
const BAD = /\.toLocale(?:Date|Time)String\((?:\)|undefined|\[\]|LANG\b)|(?:\bd\([^()]*\)|new Date\([^()]*\))\.toLocaleString\((?:\)|LANG\b)/g;

function offenders(text) {
  const out = [];
  text.split("\n").forEach((l, i) => {
    if (!l.match(BAD)) return;
    out.push({ n: i + 1, l: l.trim() });
  });
  return out;
}

// The CSV columns, by the file they write. Each is checked to really sit in a
// downloadCsv call, so an on-screen line can't hide behind this list.
const CSV_FILES = ["fenceflow-jobs.csv", "-shifts.csv", "-jobs.csv", "time-detail.csv"];

test("no on-screen date uses the browser's locale or bare LANG", () => {
  const lines = html.split("\n");
  const left = offenders(html).filter(({ n }) => {
    // Walk back to the nearest downloadCsv( within 12 lines.
    for (let k = n - 1; k >= Math.max(0, n - 13); k--) {
      const m = /downloadCsv\(/.test(lines[k]) ? lines.slice(k, k + 3).join(" ") : null;
      if (m) return !CSV_FILES.some((f) => m.includes(f));
    }
    return true;
  });
  assert.deepEqual(left.map((o) => `${o.n}: ${o.l}`), [],
    "format on-screen dates with dateLocale(), so they follow the office's language");
});

test("the CSV exceptions are still CSV columns (and still exist)", () => {
  for (const f of CSV_FILES) assert.ok(html.includes(f), `CSV ${f} is gone; drop it from CSV_FILES`);
});

test("positive control: the old forms are caught", () => {
  for (const s of ["x.toLocaleDateString()", "d(a).toLocaleString()", "t.toLocaleTimeString([], hm)",
    "t.toLocaleDateString(undefined, o)", "t.toLocaleDateString(LANG, o)", "new Date(v).toLocaleString(LANG)"]) {
    assert.equal(offenders(s).length, 1, s);
  }
  for (const s of ["x.toLocaleDateString(dateLocale())", "Math.round(n).toLocaleString()",
    "t.toLocaleTimeString(dateLocale(), hm)", "new Date(x).toLocaleDateString('en-US')"]) {
    assert.equal(offenders(s).length, 0, s);
  }
});
