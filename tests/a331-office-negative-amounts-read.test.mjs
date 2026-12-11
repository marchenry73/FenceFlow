// a331 -- negative amounts in the office's "where this comes from" panel read.
//
// WHY. The explain panel (#xpOverlay) paints negative amounts red: the maths
// lines (`.xp-math div.neg`, e.g. "− Materials") and refund rows (`r.neg`).
// Both used --red #E5484D, which is 3.9:1 on white -- under WCAG AA's 4.5:1
// for text. The office already has a text-safe red: --bad (light #8C1114,
// dark #FF8A80, and #8C1114 in the Business report's print block). Reusing it
// beats adding a --red-ink twin. --red stays the overdue bar's fill, a graphic
// (3:1 is the bar there).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

function block(opener) {
  const start = css.indexOf(opener);
  assert.ok(start >= 0, `token block ${opener} found`);
  const open = start + opener.length - 1;
  return css.slice(open + 1, css.indexOf("}", open));
}
const vars = (body) => {
  const out = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) out[m[1]] = m[2].trim().toUpperCase();
  return out;
};
const LIGHT = vars(block(":root{"));
const THEMES = [
  ["light", LIGHT],
  ["dark", { ...LIGHT, ...vars(block(':root:not([data-theme="light"]){')) }],
  ["dark (picked)", { ...LIGHT, ...vars(block(':root[data-theme="dark"]{')) }],
];

const L = (hex) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(full.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("--bad clears 4.5:1 on the panel's surface and the total row's paper, in every theme", () => {
  for (const [name, t] of THEMES) {
    for (const bg of ["--surface", "--paper"]) {
      const c = contrast(t["--bad"], t[bg]);
      assert.ok(c >= 4.5, `${name}: --bad ${t["--bad"]} on ${bg} ${t[bg]} is ${c.toFixed(2)}:1`);
    }
  }
});

test("the Business report's print block keeps a text-safe --bad on white", () => {
  const print = html.match(/@media print\{\s*:root,[^{]*\{([^}]*)\}/);
  assert.ok(print, "print token block found");
  const bad = vars(print[1])["--bad"];
  assert.ok(bad && contrast(bad, "#FFFFFF") >= 4.5, `print --bad ${bad}`);
});

test("negative amounts are painted with --bad, not --red", () => {
  assert.match(css, /\.xp-math div\.neg span:last-child\{color:var\(--bad\)\}/);
  assert.match(html, /style="\$\{r\.neg \? 'color:var\(--bad\)' : ''\}"/);
  assert.doesNotMatch(html, /color:var\(--red\)/, "no text is painted with --red");
});

test("--red is left only as the overdue bar's fill; CANARY: as text it fails", () => {
  const uses = [...html.matchAll(/var\(--red\)/g)].map((m) => html.slice(Math.max(0, m.index - 120), m.index));
  assert.equal(uses.length, 1, "exactly one --red use left");
  assert.match(uses[0], /bizBacklog/, "and it is the backlog chart's overdue bar");
  assert.ok(contrast(LIGHT["--red"], "#FFFFFF") < 4.5, "#E5484D on white is under AA (why the text moved)");
});
