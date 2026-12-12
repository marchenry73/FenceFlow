// a397 -- Reports > "Your people" cards and the crew scorecard keep the 12px
// text floor, and the cards' figure row wraps on a phone.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a393
// (cycles 60-73) brought badges, headers, labels, captions, chart labels,
// counters, search heads and the Reports hero up to it. Cycle 77 (11 Dec 2026)
// took the people layout:
//  - `.person .rl` -- the role line under a crew member's name, 11px uppercase.
//  - `.person .fig span` -- "hours / labour / jobs" under each figure, 11px.
//  - `.sc-grid .m span` -- the scorecard's "HOURS / LABOUR COST / ..." words,
//    11px uppercase.
// All three are 12px now, with the same muted ink, so no contrast pair moved.
//
// The figure row (`.person .fig`) was a no-wrap flex row. At 360px two cards
// share the row (`.people` is 1fr 1fr under 700px), leaving about 129px inside
// each, and "$12,480" + "38.5" + "4" with "main-d'œuvre" under them is wider
// than that at 11px already. It now wraps, so the last figure drops under the
// first instead of running past the card's border.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const SLICE = [
  /(^|[\s>+~])\.person \.rl$/,
  /(^|[\s>+~])\.person \.fig span$/,
  /(^|[\s>+~])\.sc-grid \.m span$/,
];

function sliceRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => SLICE.some((re) => re.test(s.trim()))));
}

function fontPx(dec) {
  const f = dec.match(/font-size:\s*([\d.]+)px/) || dec.match(/font:[^;]*?\b([\d.]+)px/);
  return f ? Number(f[1]) : null;
}

test("the role line is 12px and keeps its muted uppercase", () => {
  assert.match(css, /\.person \.rl\{font-size:12px;color:var\(--muted\);text-transform:uppercase;letter-spacing:\.4px;margin-top:2px\}/);
});

test("the words under each card figure are 12px and muted", () => {
  assert.match(css, /\.person \.fig span\{font-size:12px;color:var\(--muted\)\}/);
});

test("the scorecard's figure words are 12px, muted and uppercase", () => {
  assert.match(css, /\.sc-grid \.m span\{font-size:12px;color:var\(--muted\);text-transform:uppercase;letter-spacing:\.4px\}/);
});

test("no rule in these three slices sets a font under 12px", () => {
  const rules = sliceRules(css);
  assert.ok(rules.length >= 3, "found " + rules.length + " rules");
  assert.deepEqual(rules.filter((r) => (fontPx(r.dec) ?? 12) < 12).map((r) => r.sel), []);
});

test("the card's figure row wraps, keeps its column gap and tabular digits", () => {
  const m = css.match(/\.person \.fig\{([^}]*)\}/);
  assert.ok(m, ".person .fig rule present");
  assert.match(m[1], /display:flex/);
  assert.match(m[1], /flex-wrap:wrap/);
  assert.match(m[1], /gap:\s*\d+px 14px/, "row gap, then the old 14px column gap");
  assert.match(m[1], /font-variant-numeric:tabular-nums/);
});

test("the figures themselves keep their size", () => {
  assert.match(css, /\.person \.fig b\{display:block;font-size:17px;font-weight:700;line-height:1\.15\}/);
  assert.match(css, /\.sc-grid \.m b\{display:block;font-size:21px;font-weight:800;/);
});

test("the cards still render the three figures with their words", () => {
  const i = html.indexOf("$('peopleCards').innerHTML");
  assert.ok(i > 0);
  const body = html.slice(i, i + 1500);
  for (const k of ["repPeopleHoursWord", "repPeopleLabourWord", "repPeopleJobsWord"]) {
    assert.ok(body.includes(k), k);
  }
  assert.match(body, /<div class="fig">/);
});
