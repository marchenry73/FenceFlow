// a339 -- the admin console's teal words read (AA).
//
// WHY. admin.html coloured its "ok" status pill (11px), its success messages
// and the onboarding caption "Up and running" with --teal #0E8C7B: about
// 4.2:1 on white, less on the pill's own teal tint, and under 4.5:1 on the
// dark surface (the page never gave --teal a dark value). On 11 Dec 2026
// (night shift cycle 19) the page took the office's --teal-ink (light
// #0B6E60, dark #2CC4AE, dashboard.html's values). --teal stays for the
// onboarding beads, borders and tints, where 3:1 is enough.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/admin.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.replace("#", "").slice(i, i + 2), 16));
const lumRgb = (c) => {
  const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratioRgb = (a, b) => { const [x, y] = [lumRgb(a), lumRgb(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// color-mix(in srgb, X p%, transparent) painted over a surface = X at p% alpha.
const tint = (x, p, under) => rgb(x).map((c, i) => Math.round(c * p + rgb(under)[i] * (1 - p)));

const blocks = [
  css.match(/:root\{([^}]*)\}/)[1],
  css.match(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/)[1],
  css.match(/:root\[data-theme="dark"\]\{([^}]*)\}/)[1],
];
const v = (block, name) => (block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];

test("--teal-ink is the office's text-safe teal in every theme form", () => {
  const dash = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
  const dashVals = [...dash.matchAll(/--teal-ink:\s*(#[0-9A-Fa-f]{6})/g)].map((m) => m[1].toUpperCase());
  for (const b of blocks) assert.ok(v(b, "teal-ink"), "--teal-ink in every theme block");
  assert.equal(v(blocks[1], "teal-ink"), v(blocks[2], "teal-ink"), "dark --teal-ink is the same both ways");
  for (const b of blocks) {
    assert.ok(dashVals.includes(v(b, "teal-ink").toUpperCase()), `${v(b, "teal-ink")} is one of the office's --teal-ink values`);
  }
});

test("teal words clear AA on the surface, the paper and the ok pill, light and dark", () => {
  const teal = v(blocks[0], "teal");
  for (const [name, b] of [["light", blocks[0]], ["dark", blocks[1]]]) {
    const ink = v(b, "teal-ink");
    const surface = v(b, "surface") || v(blocks[0], "surface");
    const paper = v(b, "paper") || v(blocks[0], "paper");
    for (const [where, bg] of [["surface", rgb(surface)], ["paper", rgb(paper)], ["ok pill", tint(teal, 0.16, surface)]]) {
      const r = ratioRgb(rgb(ink), bg);
      assert.ok(r >= 4.5, `${name}: --teal-ink on the ${where} ${r.toFixed(2)}`);
    }
  }
  // The reason for the change: --teal as text fails on white and on the dark surface.
  assert.ok(ratioRgb(rgb(teal), rgb(v(blocks[0], "surface"))) < 4.5, "--teal on white");
  assert.ok(ratioRgb(rgb(teal), rgb(v(blocks[1], "surface"))) < 4.5, "--teal on the dark surface");
});

test("every teal word uses --teal-ink; --teal is left only in beads, borders and tints", () => {
  const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`)) || [])[1] || "";
  assert.match(rule(".msg.ok"), /color:var\(--teal-ink\)/);
  assert.match(rule(".pill.ok"), /[;\s]color:\s*var\(--teal-ink\)/);
  assert.match(html, /color:\$\{done \? 'var\(--teal-ink\)' : 'var\(--muted\)'\}/, "the onboarding caption");
  // No `color: var(--teal)` anywhere, in CSS or in markup the script builds.
  assert.doesNotMatch(html, /(?<![-\w])color:\s*\$?\{?[^;"]{0,20}var\(--teal\)/);
});
