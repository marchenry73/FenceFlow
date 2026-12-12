// a383 -- office KPI tile labels keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a382
// (cycles 60-62) brought badges and table headers up to it. The KPI tiles were
// next: `.stat .l` (the uppercase caption under each big figure on the
// dashboard, the follow-up strip and the business report) had two rules, 11px
// and a later 10.5px that won, and the business report's `.stat .biz-sub` line
// was 11.5px. On 11 Dec 2026 (night shift cycle 63) all three went to 12px. The
// labels stay uppercase, letter-spaced and in secondary ink, so they are still
// far quieter than the 27-29px figure above them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

// Rules whose selector targets text inside a KPI tile (`.stat .l`,
// `.stat .biz-sub`, `#x .stat .l`), but not the figure (`.stat .n`).
function tileTextRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => /\.stat\s+\.(l|biz-sub)$/.test(s.trim())));
}

function smallTileTextRules(src) {
  return tileTextRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

test("both KPI label rules are 12px and the winning one keeps its quiet look", () => {
  const labels = tileTextRules(css).filter((r) => /\.stat \.l$/.test(r.sel) && /font-size:/.test(r.dec));
  assert.equal(labels.length, 2, labels.map((r) => r.dec.slice(0, 60)).join(" | "));
  for (const r of labels) assert.match(r.dec, /font-size:12px/);
  assert.match(css, /\.stat \.l\{font-size:12px;letter-spacing:\.09em;color:var\(--text-secondary\)\}/);
  assert.match(css, /\.stat \.l\{font-size:12px;color:var\(--muted\);text-transform:uppercase/);
});

test("the business report's tile sub-line is 12px", () => {
  assert.match(css, /\.stat \.biz-sub\{font-size:12px;/);
});

test("no rule for words inside a KPI tile sets a font under 12px", () => {
  assert.ok(tileTextRules(css).length >= 3, `found ${tileTextRules(css).length} tile text rules`);
  assert.deepEqual(smallTileTextRules(css).map((r) => r.sel), []);
});

test("KPI labels in the scripts carry no inline size", () => {
  assert.deepEqual([...html.matchAll(/<div class="l"[^>]*style="[^"]*font-size[^>]*>/g)].map((m) => m[0]), []);
});

test("CANARY: a planted small tile label would be caught, the figure would not", () => {
  assert.equal(smallTileTextRules(css + "\n#tab-x .stat .l{font-size:11px}").length, 1);
  assert.equal(smallTileTextRules(css + "\n.stat .biz-sub{font-size:10.5px}").length, 1);
  assert.equal(smallTileTextRules(css + "\n.stat .n{font-size:9px}").length, 0);
});
