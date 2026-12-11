// a388 -- office chart labels keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a387
// (cycles 60-67) covered badges, table headers, KPI labels, help text, field
// labels and captions. Chart text was next (11 Dec 2026, night shift cycle 68):
// `.chart .axis-label` (axis ticks, bar names, the donut's "total") and
// `.chart .val-label` (the figure on a bar) went from 11px to 12px. Their ink
// tokens and the value label's bold weight stay.
//
// The charts are SVGs with a 560-unit viewBox drawn at width:100%, so these
// sizes are in viewBox units: the label is 12 CSS px when the chart is 560px
// wide, and smaller on a narrower chart (a phone). That's queued as its own
// item (draw the viewBox at the chart's real width). This test only pins the
// declared floor and the spacing the charts rely on at 12 units.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const CHART_TEXT = /\.(axis-label|val-label)$/;

function chartTextRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => CHART_TEXT.test(s.trim())));
}

function smallChartTextRules(src) {
  return chartTextRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("axis labels are 12 units in the secondary ink", () => {
  assert.match(css, /\.chart \.axis-label\{fill:var\(--text-secondary\);font-size:12px\}/);
});

test("value labels are 12 units, bold, in the primary ink", () => {
  assert.match(css, /\.chart \.val-label\{fill:var\(--text-primary\);font-size:12px;font-weight:700\}/);
});

test("no chart text rule sets a font under 12px, and no inline chart text does either", () => {
  assert.ok(chartTextRules(css).length >= 2, `found ${chartTextRules(css).length} chart text rules`);
  assert.deepEqual(smallChartTextRules(css).map((r) => r.sel), []);
  // The donut's total is the only inline size on chart text, and it's bigger.
  const inline = [...html.matchAll(/class="(?:axis|val)-label"[^>]*?style="[^"]*font-size:\s*([\d.]+)px/g)]
    .map((m) => Number(m[1]));
  assert.ok(inline.every((n) => n >= 12), `inline chart sizes: ${inline}`);
});

test("trendPair still lifts a crowded second value one full label height", () => {
  // Two value labels closer than 12 units are pulled apart by 12 units. Digits
  // are about 0.72em tall, so at 12 units they still don't touch.
  assert.match(html, /if \(Math\.abs\(ya - yb\) < 12\) yb = Math\.min\(ya, yb\) - 12;/);
});

test("CANARY: a planted small chart label would be caught, look-alikes would not", () => {
  assert.equal(smallChartTextRules(css + "\n.chart .axis-label{font-size:11px}").length, 1);
  assert.equal(smallChartTextRules(css + "\n.chart .val-label{font-size:10px}").length, 1);
  assert.equal(smallChartTextRules(css + "\n.axis-labels{font-size:11px}").length, 0);
  assert.equal(smallChartTextRules(css + "\n.mr-assign label{font-size:11px}").length, 0);
});
