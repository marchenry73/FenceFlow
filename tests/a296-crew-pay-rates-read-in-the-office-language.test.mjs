// a296 -- A CREW MEMBER'S PAY RATE READS IN THE OFFICE'S LANGUAGE.
//
//   node --test tests/a296-crew-pay-rates-read-in-the-office-language.test.mjs
//
// WHY THIS EXISTS. Every rate cell in website/dashboard.html glued an English
// unit onto the amount (`money(rate) + '/hr'`, `+ '/ft'`), so a Spanish office
// read "$1.50/ft" in the pay table and the Team tab, beside "pies" everywhere
// else on the page. Five sites:
//   - Team > crew list, hourly (payCell) and per-foot (empPayCell);
//   - the pay week's rate cell (renderPay; per-foot only at first, and since
//     pass 49 the hourly rate too, so the column reads "$32.00/hr" beside
//     "$1.50/ft" instead of a bare "$32.00");
//   - the setup wizard's Crew step, both pay types (swCrewHtml).
// They now all go through one helper, fmtRate(v, perFoot), and the unit word
// is the ratePerHr / ratePerFt key in each language.
//
// WHAT IT CHECKS.
//   1. No `money(...) + '/hr'` or `'/ft'` is left anywhere in the page, and each
//      of the five sites calls fmtRate with the right pay type.
//   2. fmtRate, run for real, reads "$32.00/hr", "$32.00/hora", "$32.00/h",
//      "$1.50/ft", "$1.50/pie", "$1.50/pi".
//   3. The keys exist in all three languages, each holds exactly one %s, and
//      the es/fr unit is not the English one.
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

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = lang[c][key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

function upTo(startsWith, end) {
  const i = html.indexOf(startsWith);
  assert.ok(i >= 0, `missing: ${startsWith}`);
  return html.slice(i, html.indexOf(end, i) + end.length);
}

test("no rate cell glues an English unit onto the amount", () => {
  assert.doesNotMatch(html, /money\([^)]*\)\s*\+\s*['"]\/(hr|ft|h)['"]/);
  // Each site, with its pay type.
  assert.match(upTo("const payCell =", ";\n"), /fmtRate\(rate, false\)/);
  assert.match(upTo("const empPayCell =", ";\n"), /fmtRate\(e\.per_foot_rate, true\)/);
  // The pay week's rate cell names its unit for BOTH pay types (pass 49):
  // an hourly worker's bare "$32.00" sat in the same column as "$1.50/pie",
  // so the column didn't say what each figure was.
  const pay = upTo("function renderPay(ot)", "$('payAssumption')");
  assert.match(pay, /:\s*fmtRate\(r\.rate, r\.perFoot\);/);
  assert.doesNotMatch(pay, /money\(r\.rate\)/, "the pay table's hourly rate is a bare amount again");
  const crew = upTo("function swCrewHtml(", "join('');");
  assert.match(crew, /fmtRate\(e\.per_foot_rate, true\)/);
  assert.match(crew, /fmtRate\(e\.hourly_rate, false\)/);
});

test("fmtRate reads the rate in each language", () => {
  const src = [upTo("const money =", ";\n"), upTo("const esc =", ";\n"), upTo("const fmtRate =", ";\n")].join("\n");
  const run = (LANG, v, perFoot) => {
    const ctx = { tr: trFor(LANG), v, perFoot };
    vm.createContext(ctx);
    vm.runInContext(src + "\nthis.out = fmtRate(v, perFoot);", ctx);
    return ctx.out;
  };
  assert.equal(run("en", 32, false), "$32.00/hr");
  assert.equal(run("es", 32, false), "$32.00/hora");
  assert.equal(run("fr", 32, false), "$32.00/h");
  assert.equal(run("en", 1.5, true), "$1.50/ft");
  assert.equal(run("es", 1.5, true), "$1.50/pie");
  assert.equal(run("fr", 1.5, true), "$1.50/pi");
});

test("the rate keys exist in every language with one hole", () => {
  for (const c of ["en", "es", "fr"]) {
    for (const k of ["ratePerHr", "ratePerFt"]) {
      const v = lang[c][k];
      assert.equal(typeof v, "string", `${c}.${k}`);
      assert.equal(v.split("%s").length - 1, 1, `${c}.${k}: ${v}`);
    }
  }
  for (const c of ["es", "fr"]) {
    assert.doesNotMatch(lang[c].ratePerHr, /\/hr\b/, `${c}.ratePerHr`);
    assert.doesNotMatch(lang[c].ratePerFt, /\/ft\b/, `${c}.ratePerFt`);
  }
});
