// a398 -- Reports > "Your people": the inactive crew dot is a hollow --muted
// ring with a spoken label, not a pale hardcoded fill.
//
// WHY. Cycle 78's audit (11 Dec 2026) found `.dot.ina{background:#B9C0CA}`:
//  - 1.8:1 on the white card in light mode, under the 3:1 a graphic needs
//    (WCAG 1.4.11), and no dark-mode value of its own;
//  - active vs inactive told by colour alone (WCAG 1.4.1) -- a green dot and a
//    grey dot of the same shape;
//  - nothing for a screen reader: the card is a <button> whose name was the
//    crew member's name and figures, with no word that they had left.
// The scorecard (after a tap) did say "no longer active"; the card did not.
// Now the inactive dot is a ring (shape cue) in var(--muted), and a crew
// member whose record is marked inactive gets role="img" + a translated label.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

function lum(hex) {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
function tok(block, name) {
  const m = block.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6})"));
  return m && m[1];
}

test("no hardcoded colour is left on the inactive dot", () => {
  assert.doesNotMatch(css, /B9C0CA/i);
  const m = css.match(/\.dot\.ina\{([^}]*)\}/);
  assert.ok(m, ".dot.ina rule present");
  assert.doesNotMatch(m[1], /#[0-9A-Fa-f]{3,8}\b/);
});

test("the inactive dot is a hollow ring in --muted (a shape cue, not just a colour)", () => {
  const m = css.match(/\.dot\.ina\{([^}]*)\}/);
  assert.match(m[1], /background:transparent/);
  assert.match(m[1], /box-shadow:inset 0 0 0 2px var\(--muted\)/);
});

test("the active dot and the dot's size are unchanged", () => {
  assert.match(css, /\.dot\.act\{background:var\(--series-3\)\}/);
  assert.match(css, /\.dot\{width:8px;height:8px;border-radius:50%;display:inline-block;flex:none\}/);
});

test("--muted on the card surface clears 3:1 in light and dark", () => {
  const root = html.match(/:root\{([\s\S]*?)\n\s*\}/);
  const dark = html.match(/:root\[data-theme="dark"\]\{([\s\S]*?)\}/);
  assert.ok(root && dark);
  const lightMuted = tok(root[1], "muted");
  const lightSurface = tok(root[1], "surface");
  const darkMuted = tok(dark[1], "muted");
  const darkSurface = tok(dark[1], "surface");
  for (const [m, s, mode] of [[lightMuted, lightSurface, "light"], [darkMuted, darkSurface, "dark"]]) {
    assert.ok(m && s, mode + " tokens found");
    assert.ok(ratio(m, s) >= 3, mode + " " + m + " on " + s + " = " + ratio(m, s).toFixed(2));
  }
});

test("an inactive crew member's dot is spoken; live and no-record dots are hidden", () => {
  const i = html.indexOf("crew.map(c => {");
  assert.ok(i > 0);
  const body = html.slice(i, i + 2200);
  assert.match(body, /const dotSays = c\.emp && c\.emp\.is_active === false\s*\?\s*' role="img" aria-label="' \+ esc\(tr\('repPeopleNotActive'\)\) \+ '"' : ' aria-hidden="true"';/);
  assert.match(body, /<span class="dot ' \+ \(live \? 'act' : 'ina'\) \+ '"' \+ dotSays \+ '><\/span>/);
});

test("repPeopleNotActive exists in en, es and fr, with no leading separator", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const src = readFileSync(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url), "utf8");
    const m = src.match(/repPeopleNotActive:'([^']+)'/);
    assert.ok(m, lang);
    assert.doesNotMatch(m[1], /^\s*·/, lang + " label reads on its own");
  }
});
