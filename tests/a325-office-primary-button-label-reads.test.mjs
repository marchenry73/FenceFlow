// a325 -- the office's primary button has its own colour pair, and its label reads.
//
// WHY. dashboard.html's `.btn` (Save, Send, Create job, every primary action)
// was white text on --orange. Light --orange is the brand mark #FF5A1F: white
// on it is 3.1:1. Dark --orange is #FF7A45: white on it is about 2.6:1. Both
// are under WCAG AA's 4.5:1 for a 14px label. The fix (Phase 2, item 1) gives
// the button its own tokens: --cta / --on-cta / --cta-hover. Light is the deep
// CTA orange #C43B08 with white; dark is the bright #FF7A45 with navy ink
// #0B111C. --orange stays the brand mark for logo, hairlines and focus rings.
//
// This reads the three token blocks (light :root, the prefers-color-scheme
// dark block, and [data-theme="dark"]) and computes contrast.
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
const DARK_MEDIA = vars(block(':root:not([data-theme="light"]){'));
const DARK_PICKED = vars(block(':root[data-theme="dark"]{'));

const L = (hex) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(full.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("light theme: the CTA pair is the backlog's deep orange with white", () => {
  assert.equal(LIGHT["--cta"], "#C43B08");
  assert.equal(LIGHT["--on-cta"], "#FFFFFF");
  assert.ok(LIGHT["--cta-hover"], "a hover colour is set");
});

test("both dark blocks carry the same CTA pair: bright orange with navy ink", () => {
  for (const [name, t] of [["prefers-color-scheme", DARK_MEDIA], ['data-theme="dark"', DARK_PICKED]]) {
    assert.equal(t["--cta"], "#FF7A45", `${name} --cta`);
    assert.equal(t["--on-cta"], "#0B111C", `${name} --on-cta`);
    assert.equal(t["--cta-hover"], DARK_MEDIA["--cta-hover"], `${name} --cta-hover matches the other dark block`);
  }
});

test("the label clears 4.5:1 on the button and on its hover, in both themes", () => {
  for (const [name, t] of [["light", LIGHT], ["dark", DARK_MEDIA], ["dark (picked)", DARK_PICKED]]) {
    for (const bg of ["--cta", "--cta-hover"]) {
      const c = contrast(t["--on-cta"], t[bg]);
      assert.ok(c >= 4.5, `${name}: --on-cta on ${bg} is ${c.toFixed(2)}:1`);
    }
  }
});

test("the button stands out from the page around it (3:1, non-text contrast)", () => {
  assert.ok(contrast(LIGHT["--cta"], LIGHT["--surface"]) >= 3, "light button on the white surface");
  assert.ok(contrast(LIGHT["--cta"], LIGHT["--bg"]) >= 3, "light button on the page");
  for (const t of [DARK_MEDIA, DARK_PICKED]) {
    assert.ok(contrast(t["--cta"], t["--surface"]) >= 3, "dark button on the dark surface");
    assert.ok(contrast(t["--cta"], t["--bg"]) >= 3, "dark button on the dark page");
  }
});

test(".btn paints with the CTA tokens, and the old --btn-hover is gone", () => {
  const btn = css.match(/(^|[\s}])\.btn\{([^}]*)\}/);
  assert.ok(btn, ".btn rule found");
  assert.match(btn[2], /background:var\(--cta\)/);
  assert.match(btn[2], /color:var\(--on-cta\)/);
  assert.doesNotMatch(btn[2], /color:#fff/i, "no fixed white label");
  const hover = css.match(/(^|[\s}])\.btn:hover\{([^}]*)\}/);
  assert.ok(hover, ".btn:hover rule found");
  assert.match(hover[2], /background:var\(--cta-hover\)/);
  assert.doesNotMatch(html, /--btn-hover/, "the old hover token has no reader or writer left");
});

test("the confirm dialog's Yes button follows the CTA, not the brand orange", () => {
  // .btn's label is --on-cta (navy in dark), so a script that repaints a
  // .btn with --orange would put white-on-#FF5A1F (light) back on screen.
  // Since a329 the dialog swaps a class (.btn.danger) instead of painting an
  // inline background, so the label changes with the fill.
  assert.match(html, /\$\('askYes'\)\.classList\.toggle\('danger', !!danger\)/);
  assert.doesNotMatch(html, /\$\('askYes'\)\.style\.background/, "no inline fill left on Yes");
  assert.doesNotMatch(html, /\.style\.background\s*=[^;\n]*var\(--orange\)/, "no script paints a button with the brand orange");
});

test("--orange stays the brand mark, and the CANARY: white on it fails as a label", () => {
  assert.equal(LIGHT["--orange"], "#FF5A1F", "light brand orange unchanged");
  assert.equal(DARK_MEDIA["--orange"], "#FF7A45", "dark brand orange unchanged");
  assert.ok(contrast("#FFFFFF", LIGHT["--orange"]) < 4.5, "light: white on brand orange is under AA (why .btn moved off it)");
  assert.ok(contrast("#FFFFFF", DARK_MEDIA["--orange"]) < 4.5, "dark: white on the dark orange is under AA");
});
