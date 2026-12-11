// a337 -- the admin console's red words read (AA).
//
// WHY. admin.html coloured its danger buttons (Suspend, Delete…), error
// messages, the "bad" status pill and a lagging app version with --red
// #E5484D: 3.9:1 on white, 3.7:1 on the paper, under AA for 12-15px text.
// On 11 Dec 2026 (night shift cycle 17) the page took the office's
// text-safe red, --bad (light #8C1114, dark #FF8A80, dashboard.html's values).
// --red stays only for borders and tints, where 3:1 is enough.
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
const ratio = (a, b) => ratioRgb(rgb(a), rgb(b));
// color-mix(in srgb, X p%, transparent) painted over a surface = X at p% alpha.
const tint = (x, p, under) => rgb(x).map((c, i) => Math.round(c * p + rgb(under)[i] * (1 - p)));

const blocks = [
  css.match(/:root\{([^}]*)\}/)[1],
  css.match(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/)[1],
  css.match(/:root\[data-theme="dark"\]\{([^}]*)\}/)[1],
];
const v = (block, name) => (block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];

test("--bad is the office's text-safe red in every theme form", () => {
  const dash = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
  const dashVals = [...dash.matchAll(/--bad:(#[0-9A-Fa-f]{6})/g)].map((m) => m[1].toUpperCase());
  for (const b of blocks) assert.ok(v(b, "bad"), "--bad in every theme block");
  assert.equal(v(blocks[1], "bad"), v(blocks[2], "bad"), "dark --bad is the same both ways");
  for (const b of blocks) assert.ok(dashVals.includes(v(b, "bad").toUpperCase()), `${v(b, "bad")} is one of the office's --bad values`);
});

test("red words clear AA on the surface, the paper and the bad pill, light and dark", () => {
  const red = v(blocks[0], "red");
  for (const [name, b] of [["light", blocks[0]], ["dark", blocks[1]]]) {
    const bad = v(b, "bad");
    const surface = v(b, "surface") || v(blocks[0], "surface");
    const paper = v(b, "paper") || v(blocks[0], "paper");
    for (const [where, bg] of [["surface", rgb(surface)], ["paper", rgb(paper)], ["bad pill", tint(red, 0.14, surface)]]) {
      const r = ratioRgb(rgb(bad), bg);
      assert.ok(r >= 4.5, `${name}: --bad on the ${where} ${r.toFixed(2)}`);
    }
  }
  // The reason for the change: --red as text on white fails.
  assert.ok(ratio(red, v(blocks[0], "surface")) < 4.5);
});

test("every red word uses --bad; --red is left only in borders and tints", () => {
  const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`)) || [])[1] || "";
  assert.match(rule("button.danger"), /(?:^|;)color:var\(--bad\)/);
  assert.match(rule(".msg.err"), /color:var\(--bad\)/);
  assert.match(rule(".amm-foot.err"), /color:var\(--bad\)/);
  assert.match(rule(".pill.bad"), /[;\s]color:\s*var\(--bad\)/);
  assert.match(html, /color:\$\{behind \? 'var\(--bad\)' : 'inherit'\}/, "the lagging-version span");
  // No `color: var(--red)` anywhere, in CSS or in markup the script builds.
  assert.doesNotMatch(html, /(?<![-\w])color:\s*var\(--red\)/);
});
