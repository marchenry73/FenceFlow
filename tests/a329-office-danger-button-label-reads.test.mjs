// a329 -- the office's destructive buttons have their own colour pair, and their label reads.
//
// WHY. "Cancel this job" and the confirm dialog's destructive Yes (Delete,
// Remove...) were a `.btn` with an inline `background:var(--red)`. --red is
// #E5484D in both themes, and the light label was white: 3.9:1, under WCAG
// AA's 4.5:1. Since a325 the dark label is .btn's navy --on-cta, which passes
// on #E5484D (4.8:1) only by accident. Now a `.btn.danger` class carries both
// the fill and the label per theme: --danger / --on-danger. Light is the
// phone's ErrorRedDeep #B42318 with white (6.6:1); dark keeps #E5484D with
// navy ink. --red stays the overdue bar's fill (negative-number text moved to
// --bad in a331).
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
const THEMES = [["light", LIGHT], ["dark", DARK_MEDIA], ["dark (picked)", DARK_PICKED]];

const L = (hex) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(full.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("the danger pair is set in all three token blocks", () => {
  assert.equal(LIGHT["--danger"], "#B42318", "light matches the phone's ErrorRedDeep");
  assert.equal(LIGHT["--on-danger"], "#FFFFFF");
  for (const [name, t] of [["prefers-color-scheme", DARK_MEDIA], ['data-theme="dark"', DARK_PICKED]]) {
    assert.equal(t["--danger"], "#E5484D", `${name} --danger`);
    assert.equal(t["--on-danger"], "#0B111C", `${name} --on-danger`);
  }
});

test("the label clears 4.5:1 on the danger fill, in every theme", () => {
  for (const [name, t] of THEMES) {
    const c = contrast(t["--on-danger"], t["--danger"]);
    assert.ok(c >= 4.5, `${name}: --on-danger on --danger is ${c.toFixed(2)}:1`);
  }
});

test("the button stands out from the page around it (3:1, non-text contrast)", () => {
  for (const [name, t] of THEMES) {
    const surface = t["--surface"] || LIGHT["--surface"];
    const bg = t["--bg"] || LIGHT["--bg"];
    assert.ok(contrast(t["--danger"], surface) >= 3, `${name}: on the surface`);
    assert.ok(contrast(t["--danger"], bg) >= 3, `${name}: on the page`);
  }
});

test(".btn.danger paints fill and label together, hover included", () => {
  const rule = css.match(/\.btn\.danger,\.btn\.danger:hover\{([^}]*)\}/);
  assert.ok(rule, ".btn.danger rule (with its hover) found");
  assert.match(rule[1], /background:var\(--danger\)/);
  assert.match(rule[1], /color:var\(--on-danger\)/);
});

test("Cancel this job and the dialog's Yes use the class, not an inline --red fill", () => {
  assert.match(html, /<button class="btn danger" id="confirmCancel"/);
  assert.match(html, /\$\('askYes'\)\.classList\.toggle\('danger', !!danger\)/);
  assert.doesNotMatch(html, /background:var\(--red\)/, "no button is painted with --red any more");
  assert.doesNotMatch(html, /\.style\.background\s*=[^;\n]*var\(--red\)/, "no script paints --red as a fill");
});

test("--red is unchanged; CANARY: white on it fails as a label", () => {
  assert.equal(LIGHT["--red"], "#E5484D", "--red unchanged");
  assert.ok(contrast("#FFFFFF", LIGHT["--red"]) < 4.5, "white on #E5484D is under AA (why the button moved off it)");
});
