// a387 -- office captions keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a385
// (cycles 60-65) brought badges, table headers, KPI labels, help text and field
// labels up to it. Captions were next (11 Dec 2026, night shift cycle 67):
//  - the column word over each figure when a table becomes a phone card
//    (`td[data-label]::before`: Team crew pace, Reports costing / changes,
//    Detailed tables crew / clock, and the business report), 11px -> 12px;
//  - the job sheet header's captions (`.jh-meta .k`, `.jh-label`), 10.5px -> 12px;
//  - the pipeline column's money line under its name (`.col-v`), 11px -> 12px.
// Muted ink, weight, uppercase and spacing are what keep a caption quieter than
// its figure, so those stay. Chart axis text and the calendar have their own
// slices and are not matched here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const CAPTION = /td\[data-label\]::before$|(^|[\s>+~])\.jh-label$|\.jh-meta \.k$|(^|[\s>+~])\.col-v$/;

function captionRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => CAPTION.test(s.trim())));
}

function smallCaptionRules(src) {
  return captionRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("the phone-card column captions are 12px and stay muted", () => {
  const sized = captionRules(css).filter((r) => /data-label/.test(r.sel) && /font-size/.test(r.dec));
  assert.ok(sized.length >= 5, `found ${sized.length} sized data-label captions`);
  for (const r of sized) {
    assert.match(r.dec, /font-size:12px/, r.sel);
    assert.match(r.dec, /color:var\(--muted\)/, r.sel);
  }
});

test("the job header captions are 12px and keep their quiet look", () => {
  assert.match(css, /\.jh-meta \.k,\.jh-label\{font-size:12px;font-weight:600;color:var\(--muted\);text-transform:uppercase;letter-spacing:\.45px\}/);
  // The value under the caption stays the larger, bolder line.
  assert.match(css, /\.jh-meta \.v\{font-weight:700;font-size:14px/);
});

test("the pipeline column's money line is 12px, muted and tabular", () => {
  assert.match(css, /\.col-v\{display:block;font-size:12px;font-weight:600;color:var\(--muted\);\s*font-variant-numeric:tabular-nums/);
});

test("no caption rule sets a font under 12px", () => {
  assert.ok(captionRules(css).length >= 8, `found ${captionRules(css).length} caption rules`);
  assert.deepEqual(smallCaptionRules(css).map((r) => r.sel), []);
});

test("CANARY: planted small captions would be caught, other layouts would not", () => {
  assert.equal(smallCaptionRules(css + "\n#x td[data-label]::before{font-size:11px}").length, 1);
  assert.equal(smallCaptionRules(css + "\n.jh-label{font-size:10.5px}").length, 1);
  assert.equal(smallCaptionRules(css + "\n.col-v{font-size:11px}").length, 1);
  assert.equal(smallCaptionRules(css + "\n.chart .axis-label{font-size:11px}").length, 0);
  assert.equal(smallCaptionRules(css + "\n.col-value{font-size:11px}").length, 0);
});
