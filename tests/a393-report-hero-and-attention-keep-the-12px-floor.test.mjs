// a393 -- the Reports hero caption, the movement chips and the "Needs
// attention" reasons keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a392
// (cycles 60-72) brought badges, headers, labels, captions, chart labels,
// counters and search heads up to it. Cycle 73 (11 Dec 2026) took the next
// layout, the top of Reports and the Dashboard's movement chips:
//  - `.hero-band .cap` -- "COLLECTED" / "BY WEEK" on the dark hero band, 11px.
//  - `.delta` -- the "▲ 12% vs last month" chip on the Dashboard tiles and the
//    hero band, 11.5px.
//  - `.attn .a .why` -- the one-line reason under each "Needs attention" card,
//    11.5px.
// All three are 12px now. Inks, uppercase, shapes and tabular digits are
// unchanged, so no contrast pair moved (a333 still measures them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

// A selector part that ends on one of the three slices (with optional
// state classes such as `.delta.up`).
const SLICE = [
  /(^|[\s>+~])\.hero-band \.cap(\.[\w-]+)*$/,
  /(^|[\s>+~])\.delta(\.[\w-]+)*$/,
  /(^|[\s>+~])\.attn \.a \.why(\.[\w-]+)*$/,
];

function sliceRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => SLICE.some((re) => re.test(s.trim()))));
}

function smallSliceRules(src) {
  return sliceRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/) || r.dec.match(/font:[^;]*?\b([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("the hero caption is 12px and keeps its ink and uppercase", () => {
  assert.match(css, /\.hero-band \.cap\{font-size:12px;color:#8A93A3;text-transform:uppercase;letter-spacing:\.6px\}/);
});

test("the movement chip is 12px and keeps its bold, pill and tabular digits", () => {
  assert.match(css, /\.delta\{display:inline-block;font-size:12px;font-weight:700;border-radius:12px;\s*padding:2px 9px;margin-top:6px;font-variant-numeric:tabular-nums\}/);
});

test("the attention reason is 12px and stays muted", () => {
  assert.match(css, /\.attn \.a \.why\{display:block;font-size:12px;color:var\(--muted\);margin-top:2px\}/);
});

test("no rule in these three slices sets a font under 12px", () => {
  assert.ok(sliceRules(css).length >= 6, "base rules plus the up/down/flat chip colours");
  assert.deepEqual(smallSliceRules(css).map((r) => r.sel), []);
});

test("the page still writes those classes", () => {
  // includes(), not match(): a failed match would print the whole page.
  assert.ok(html.includes(`'<div><div class="cap">'`), "hero caption");
  assert.ok(html.includes(`'<span class="delta ' + cls + '">'`), "dashboard movement chip");
  assert.ok(html.includes(`<span class="why">'+esc(a.why)+'</span>`), "attention reason");
});

test("CANARY: planted small rules would be caught, other layouts would not", () => {
  assert.equal(smallSliceRules(css + "\n.hero-band .cap{font-size:11px}").length, 1);
  assert.equal(smallSliceRules(css + "\n.hero-band .delta.up{font:700 10px/1 serif}").length, 1);
  assert.equal(smallSliceRules(css + "\n.attn .a .why{font-size:11.5px}").length, 1);
  assert.equal(smallSliceRules(css + "\n.rd-item .why{font-size:11px}").length, 0);
  assert.equal(smallSliceRules(css + "\n.deltas{font-size:11px}").length, 0);
  assert.equal(smallSliceRules(css + "\n.capx{font-size:11px}").length, 0);
});
