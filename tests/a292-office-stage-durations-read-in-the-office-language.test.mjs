// a292 -- HOW LONG A JOB HAS SAT IN A STAGE READS IN THE OFFICE'S LANGUAGE.
//
//   node --test tests/a292-office-stage-durations-read-in-the-office-language.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's fmtDuration (the production
// board's "In this stage 1.5d" pill, its "longer than usual" tooltip and the
// "Average time to move on" column) built the figure with toFixed() and glued
// on an English "h" / "d". A French office read "Sur cette étape depuis 1.5d"
// where French says "1,5 j". It now reads through fmtHrs (the office number
// style, a290) and two unit keys, prodDurHours / prodDurDays. It also cut over
// to days on the raw figure, so 23.96 hours read "24.0h"; the cut-over is now
// on the rounded figure.
//
// WHAT IT CHECKS.
//   1. fmtDuration, run for real with the real en/es/fr strings: number style,
//      unit word, the 24-hour cut-over, and '—' for no figure.
//   2. Every language defines both unit keys, each with exactly one %s.
//   3. No duration is built with toFixed() + 'd' any more.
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

function fn(name) {
  const i = html.indexOf(`function ${name}(`);
  assert.ok(i >= 0, `missing: function ${name}`);
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
}

// The same substitution as js/i18n.mjs's tr (a270 pins every copy to it).
const trFor = (c) => (key, ...args) => {
  const out = (lang[c] || lang.en)[key] || lang.en[key] || "";
  let i = 0;
  return out.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};

function fmtDurationIn(LANG) {
  const src = [line("const HRS_LOCALE ="), line("const fmtHrs ="), fn("fmtDuration")].join("\n");
  const ctx = { LANG, tr: trFor(LANG) };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.fmtDuration = fmtDuration;", ctx);
  return ctx.fmtDuration;
}

test("fmtDuration reads each office language's number style and unit word", () => {
  const en = fmtDurationIn("en"), es = fmtDurationIn("es"), fr = fmtDurationIn("fr");
  assert.equal(en(1.5), "1.5h", "English reads as before");
  assert.equal(en(36), "1.5d", "English reads as before");
  // es/fr put a no-break space before the unit so a narrow pill never
  // wraps "1,5" away from its "j".
  assert.equal(es(1.5), "1.5 h", "Spanish keeps the decimal point, like the money");
  assert.equal(es(36), "1.5 d");
  assert.equal(fr(1.5), "1,5 h", "French reads a decimal comma");
  assert.equal(fr(36), "1,5 j", "French counts days in jours");
  assert.equal(fr(24 * 1000).replace(/[  ]/g, " "), "1 000,0 j", "thousands grouped");
  assert.equal(fmtDurationIn("de")(36), "1.5d", "an unknown language falls back to English");
});

test("the hours/days cut-over is on the rounded figure", () => {
  const en = fmtDurationIn("en");
  assert.equal(en(23.94), "23.9h");
  assert.equal(en(23.96), "1.0d", "never '24.0h'");
  assert.equal(en(24), "1.0d");
  assert.equal(en(0), "0.0h");
});

test("no figure reads '—'", () => {
  const en = fmtDurationIn("en");
  assert.equal(en(null), "—");
  assert.equal(en(undefined), "—");
  assert.equal(en(NaN), "—");
  assert.equal(en(Infinity), "—");
});

test("every language defines both unit keys with one %s", () => {
  for (const c of ["en", "es", "fr"]) {
    for (const k of ["prodDurHours", "prodDurDays"]) {
      assert.equal(typeof lang[c][k], "string", `${c}.${k} missing`);
      assert.equal((lang[c][k].match(/%s/g) || []).length, 1, `${c}.${k} needs exactly one %s`);
    }
  }
});

test("no duration is built with toFixed() + 'd' any more", () => {
  const bad = [];
  html.split("\n").forEach((l, i) => {
    if (/toFixed\(\d\)\s*\+\s*['"`]\s?d\b/.test(l)) bad.push(`${i + 1}: ${l.trim()}`);
  });
  assert.deepEqual(bad, [], "duration still formatted with toFixed():\n" + bad.join("\n"));
});
