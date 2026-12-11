// a335 -- the admin console's orange buttons and orange words read (AA).
//
// WHY. admin.html painted its primary buttons white on brand #FF5A1F (3.1:1),
// its "View stack" links #FF5A1F on white (3.1:1 at 12.5px), and the stat
// tiles' notes ("at least", unpriced, dormant) #B23800, which is fine on white
// but 2.8:1 on the dark theme's #141C29. On 11 Dec 2026 (night shift cycle 15)
// the page took the office's CTA pair: light #C43B08 / white, dark #FF7A45 /
// navy #0B111C. --orange stays the brand mark (logo, header rule, focus rings,
// the selected rail tab). a333 measures button.primary; this test pins the
// text uses a333 can't see (words on an inherited surface).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/admin.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

const lum = (hex) => {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// The three theme blocks, in source order: light root, dark media query, forced dark.
const blocks = [
  css.match(/:root\{([^}]*)\}/)[1],
  css.match(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/)[1],
  css.match(/:root\[data-theme="dark"\]\{([^}]*)\}/)[1],
];
const v = (block, name) => (block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];

test("every theme form defines the CTA pair, and the dark forms agree", () => {
  for (const b of blocks) for (const n of ["cta", "on-cta", "cta-hover"]) assert.ok(v(b, n), `--${n} in every theme block`);
  for (const n of ["cta", "on-cta", "cta-hover"]) assert.equal(v(blocks[1], n), v(blocks[2], n), `dark --${n} is the same both ways`);
});

test("button labels, links and stat notes clear AA in light and dark", () => {
  const light = { cta: v(blocks[0], "cta"), on: v(blocks[0], "on-cta"), hover: v(blocks[0], "cta-hover"), surface: v(blocks[0], "surface") };
  const dark = { cta: v(blocks[1], "cta"), on: v(blocks[1], "on-cta"), hover: v(blocks[1], "cta-hover"), surface: v(blocks[1], "surface") };
  for (const [name, t] of [["light", light], ["dark", dark]]) {
    assert.ok(ratio(t.on, t.cta) >= 4.5, `${name}: label on button ${ratio(t.on, t.cta).toFixed(2)}`);
    assert.ok(ratio(t.on, t.hover) >= 4.5, `${name}: label on hovered button ${ratio(t.on, t.hover).toFixed(2)}`);
    assert.ok(ratio(t.cta, t.surface) >= 4.5, `${name}: orange words on the surface ${ratio(t.cta, t.surface).toFixed(2)}`);
  }
});

test("the rules use the pair, not the brand mark", () => {
  const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.]/g, "\\.")}\\{([^}]*)\\}`)) || [])[1] || "";
  assert.match(rule("button.primary"), /background:var\(--cta\)/);
  assert.match(rule("button.primary"), /color:var\(--on-cta\)/);
  assert.match(rule("button.primary:hover"), /background:var\(--cta-hover\)/);
  assert.match(rule("button.linklike"), /color:var\(--cta\)/);
  assert.match(rule(".stat .note"), /color:var\(--cta\)/);
  assert.ok(!/--orange-dk/.test(css), "the retired --orange-dk is gone");
  assert.match(rule(".logo span"), /color:var\(--orange\)/, "the logo keeps the brand orange");
});
