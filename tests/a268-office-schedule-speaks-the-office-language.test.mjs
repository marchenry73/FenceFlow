// a268 -- THE OFFICE'S SCHEDULE SPEAKS THE OFFICE'S LANGUAGE.
//
//   node --test tests/a268-office-schedule-speaks-the-office-language.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's renderCal wrote its weekday
// labels from a fixed ['Sun','Mon',...] list and its month title with
// toLocaleDateString('en-US'), so a Spanish or French office read
// "December 2026 / Sun Mon Tue" over a page in its own language. "+N more"
// and a chip's "(continues)" tooltip were English too. The week title used
// the BROWSER's locale (undefined), not the office's, so it could disagree
// with the month title. And the ‹ › arrows said "Previous month" / "Next
// month" in week view, where they step a week.
//
// WHAT IT CHECKS.
//   1. renderCal hard-codes no English and no fixed locale.
//   2. calWeekdayNames, run for real, gives Sunday..Saturday in each language,
//      without French's trailing stop.
//   3. The arrows' label follows the view, and the key goes into
//      data-t-title so a language change doesn't put the month label back.
//   4. Every new key exists in en/es/fr, and calMoreN keeps its %s.
//   5. setLang repaints a schedule that has been drawn, guarded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}

const renderSrc = region("function renderCal(){", "// Drag-and-drop rescheduling.");
const lang = {};
for (const code of ["en", "es", "fr"]) {
  lang[code] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${code}.mjs`)).href)).default;
}

test("renderCal hard-codes no English and no fixed locale", () => {
  assert.doesNotMatch(renderSrc, /'Sun'\s*,\s*'Mon'/, "the English weekday list is back");
  assert.doesNotMatch(renderSrc, /toLocaleDateString\('en-US'/, "the month title is pinned to English");
  assert.doesNotMatch(renderSrc, /toLocaleDateString\(undefined/, "a title follows the browser, not the office");
  assert.doesNotMatch(renderSrc, / more<\/div>/, "'+N more' is hard-coded English");
  assert.doesNotMatch(renderSrc, /\(continues\)/, "'(continues)' is hard-coded English");
  assert.match(renderSrc, /const DOW=calWeekdayNames\(\);/);
  assert.match(renderSrc, /tr\('calMoreN', hidden\)/);
  assert.match(renderSrc, /tr\('calContinues'\)/);
  // dateLocale() (pass 69) is the office language's full locale, not bare LANG.
  assert.equal((renderSrc.match(/toLocaleDateString\(dateLocale\(\),/g) || []).length, 3,
    "the week range (both ends) and the month title all use the office's locale");
});

// The real HRS_LOCALE map and dateLocale, lifted, so the test runs what ships.
const localeSrc = [region("const HRS_LOCALE =", ";\n"), region("const dateLocale =", ";\n")].join(";\n") + ";";

test("calWeekdayNames gives Sunday..Saturday in the office language", () => {
  const fnSrc = region("function calWeekdayNames(){", "\n}\n") + "\n}";
  const run = (code) => {
    const ctx = { LANG: code };
    vm.createContext(ctx);
    vm.runInContext(localeSrc + "\n" + fnSrc + "\nthis.out = calWeekdayNames();", ctx);
    return Array.from(ctx.out);
  };
  assert.deepEqual(run("en"), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  for (const code of ["es", "fr"]) {
    const names = run(code);
    assert.equal(names.length, 7);
    // Sunday first: the grids start on Sunday (calWeekStart).
    const loc = { es: "es-US", fr: "fr-CA" }[code];
    const sunday = new Date(2026, 0, 4).toLocaleDateString(loc, { weekday: "short" }).replace(/\.$/, "");
    assert.equal(names[0], sunday);
    assert.notDeepEqual(names, run("en"), `${code} weekday names came out English`);
    for (const n of names) assert.doesNotMatch(n, /\.$/, `${code} "${n}" keeps a trailing stop`);
  }
});

test("the arrows say week in week view, and keep saying it after a language change", () => {
  assert.match(renderSrc, /\['calPrev', week \? 'calPrevWeekTitle' : 'calPrevTitle'\]/);
  assert.match(renderSrc, /\['calNext', week \? 'calNextWeekTitle' : 'calNextTitle'\]/);
  assert.match(renderSrc, /setAttribute\('data-t-title', k\)/,
    "without data-t-title, applyStaticText resets the arrows to the month label");
  assert.match(renderSrc, /setAttribute\('aria-label', b\.title\)/,
    "the arrows are icon-only: a screen reader reads aria-label, not the title");
});

test("every new key exists in en/es/fr, and calMoreN keeps its %s", () => {
  for (const key of ["calPrevWeekTitle", "calNextWeekTitle", "calMoreN", "calContinues"]) {
    for (const code of ["en", "es", "fr"]) {
      assert.ok(typeof lang[code][key] === "string" && lang[code][key].trim(), `${code}.${key} missing`);
    }
  }
  for (const code of ["en", "es", "fr"]) {
    assert.equal((lang[code].calMoreN.match(/%s/g) || []).length, 1, `${code}.calMoreN needs exactly one %s`);
  }
  assert.notEqual(lang.es.calMoreN, lang.en.calMoreN);
  assert.notEqual(lang.fr.calPrevWeekTitle, lang.en.calPrevWeekTitle);
});

test("setLang repaints a drawn schedule, guarded", () => {
  const body = region("async function setLang(code) {", "\nfunction ask(");
  assert.match(body,
    /try \{ if \(\$\('cal'\) && \$\('cal'\)\.childElementCount\) renderCal\(\); \}\s*catch \(e\)/,
    "a language change leaves the schedule's weekday and month names in the old language");
});
