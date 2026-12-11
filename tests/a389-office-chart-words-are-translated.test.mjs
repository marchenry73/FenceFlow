// a389 -- the office charts' own words follow the office language.
//
// WHY. The Reports and business-report charts wrote a few words straight into
// their SVG in English: the funnel's "x% of the step above", the donut's
// "total", and every chart's screen-reader name (aria-label "Trend over time",
// "Composition", "Conversion funnel", "Money in against what it cost", "Bar
// chart", "Column chart"). In es/fr they sat in English beside translated
// titles (found 11 Dec 2026, night shift cycle 68; fixed in cycle 69). They
// now go through tr() with keys in all three languages, and the data-tab
// repaint on a language change redraws them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const langs = {};
for (const code of ["en", "es", "fr"]) {
  langs[code] = (await import(new URL(`../website/js/i18n/${code}.mjs`, import.meta.url))).default;
}

const KEYS = [
  "chartFunnelOfAbove", "chartDonutTotal",
  "chartAriaTrend", "chartAriaDonut", "chartAriaFunnel", "chartAriaPair", "chartAriaBars", "chartAriaCols",
];
const FUNCS = ["areaTrend", "donut", "funnelV", "stackedPair", "barsH", "colsV", "trendPair"];

/** The source of one top-level `function name(` up to the next top-level function. */
function fnSource(src, name) {
  const start = src.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  const next = src.indexOf("\nfunction ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

/** English words written straight into a chart: a literal aria-label, or
    literal text between an SVG <text> tag and its close. */
function hardcodedWords(src) {
  // Code, not words: a template `${...}` or (trendPair's style) a `' + ... + '`
  // concatenation. What's left between the quotes is literal text.
  const bareOf = (s) => s.replace(/\$\{[^}]*\}/g, "").replace(/'\s*\+[\s\S]*?\+\s*'/g, "").trim();
  const out = [];
  for (const m of src.matchAll(/aria-label="([^"]*)"/g)) {
    const bare = bareOf(m[1]);
    if (/[A-Za-z]/.test(bare)) out.push(bare);
  }
  for (const m of src.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)) {
    const bare = bareOf(m[1]);
    if (/[A-Za-z]/.test(bare)) out.push(bare);
  }
  return out;
}

/** The same %s pass as website/js/i18n.mjs tr(). */
const fill = (s, ...args) => { let i = 0; return s.replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m)); };

test("every chart key exists, non-empty, in en, es and fr", () => {
  for (const code of Object.keys(langs)) {
    for (const k of KEYS) {
      assert.equal(typeof langs[code][k], "string", `${code}.${k} missing`);
      assert.ok(langs[code][k].trim(), `${code}.${k} empty`);
    }
  }
});

test("the funnel's drop line keeps exactly one %s and reads right in each language", () => {
  for (const code of Object.keys(langs)) {
    assert.equal(langs[code].chartFunnelOfAbove.match(/%s/g).length, 1, code);
  }
  assert.equal(fill(langs.en.chartFunnelOfAbove, 40), "40% of the step above");
  assert.equal(fill(langs.es.chartFunnelOfAbove, 40), "40 % del paso anterior");
  assert.equal(fill(langs.fr.chartFunnelOfAbove, 40), "40 % de l’étape d’avant");
});

test("es and fr screen-reader names are not the English ones", () => {
  for (const code of ["es", "fr"]) {
    for (const k of KEYS.filter((k) => k.startsWith("chartAria"))) {
      assert.notEqual(langs[code][k], langs.en[k], `${code}.${k} is still English`);
    }
  }
});

test("no chart function writes a word or an aria-label in English", () => {
  for (const name of FUNCS) {
    assert.deepEqual(hardcodedWords(fnSource(html, name)), [], name);
  }
  for (const k of KEYS) assert.ok(html.includes(`tr('${k}'`), `${k} is not used on the page`);
});

test("CANARY: a planted English aria-label or SVG word would be caught", () => {
  assert.deepEqual(hardcodedWords('<svg aria-label="Bar chart">'), ["Bar chart"]);
  assert.deepEqual(hardcodedWords('<text class="axis-label">total</text>'), ["total"]);
  assert.deepEqual(hardcodedWords("<text>${pct}% of the step above</text>"), ["% of the step above"]);
  assert.deepEqual(hardcodedWords('<svg aria-label="${esc(tr(\'chartAriaBars\'))}"><text>${esc(fmt(v))}</text>'), []);
  // trendPair's concatenation style: code is skipped, a planted word is not.
  assert.deepEqual(hardcodedWords("'<text x=\"1\">' + esc(fmt(v)) + '</text>'"), []);
  assert.deepEqual(hardcodedWords("'<text x=\"1\">' + esc(fmt(v)) + ' total</text>'"), ["total"]);
});
