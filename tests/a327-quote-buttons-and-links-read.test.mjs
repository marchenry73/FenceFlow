// a327 -- the homeowner quote page's buttons and orange text read (WCAG AA).
//
// WHY. quote.html's "Approve this quote" button, the pressed "Type my name /
// Draw my signature" toggle and the stage's Slide toggle were white on the
// brand orange #FF5A1F (3.1:1; hover #FF7A45 was 2.6:1). "Show the details",
// and the Copy / Download hovers, were #FF5A1F text on white (3.1:1). The
// pay button was white on teal #0E8C7B (4.2:1). All under AA's 4.5:1.
//
// The fix brings the office's tokens (dashboard.html, a325/a326) to this page:
// --cta #C43B08 with white on the light page; on the always-navy approve panel
// the office's dark-surface pair, navy #0B111C on #FF7A45; --teal-ink #0B6E60
// under the pay button's white label. --orange stays the brand mark.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/quote.html"), "utf8");
const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
const office = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function rule(opener) {
  const start = css.indexOf(opener);
  assert.ok(start >= 0, `rule ${opener.trim()} found`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}
const vars = (body) => {
  const out = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) out[m[1]] = m[2].trim().toUpperCase();
  return out;
};
const ROOTV = vars(rule(":root{"));
const PANEL = { ...ROOTV, ...vars(rule("\n  .approve{")) };

const L = (hex) => {
  const h = hex.replace("#", "");
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = "#FFFFFF";

test("the page's CTA pair is the office's light pair, and --orange stays the brand mark", () => {
  assert.equal(ROOTV["--orange"], "#FF5A1F");
  assert.equal(ROOTV["--cta"], "#C43B08");
  assert.equal(ROOTV["--on-cta"], WHITE);
  assert.ok(office.includes("--cta:#C43B08;--on-cta:#FFFFFF;--cta-hover:" + ROOTV["--cta-hover"]),
    "same light CTA tokens as dashboard.html");
  assert.ok(!/--orange-hot/.test(html), "the old hover token is gone");
});

test("light page: the CTA label and orange text clear 4.5:1 on white and paper", () => {
  for (const bg of [ROOTV["--cta"], ROOTV["--cta-hover"]]) {
    assert.ok(contrast(ROOTV["--on-cta"], bg) >= 4.5, `label on ${bg}`);
  }
  for (const bg of [WHITE, ROOTV["--paper"]]) {
    assert.ok(contrast(ROOTV["--cta"], bg) >= 4.5, `--cta as text on ${bg}`);
  }
});

test("navy approve panel: the office's dark CTA pair, readable and standing off the navy", () => {
  assert.equal(PANEL["--cta"], "#FF7A45");
  assert.equal(PANEL["--on-cta"], "#0B111C");
  assert.ok(office.includes("--cta:#FF7A45;--on-cta:#0B111C;--cta-hover:" + PANEL["--cta-hover"]),
    "same dark CTA tokens as dashboard.html");
  for (const bg of [PANEL["--cta"], PANEL["--cta-hover"]]) {
    assert.ok(contrast(PANEL["--on-cta"], bg) >= 4.5, `label on ${bg}`);
    for (const navy of [ROOTV["--ink"], ROOTV["--ink-2"]]) {
      assert.ok(contrast(bg, navy) >= 3, `${bg} button vs ${navy} panel`);
    }
  }
});

test("the pay button's white label clears 4.5:1 on --teal-ink and its hover", () => {
  assert.equal(ROOTV["--teal-ink"], "#0B6E60");
  assert.ok(contrast(WHITE, ROOTV["--teal-ink"]) >= 4.5);
  assert.ok(contrast(WHITE, ROOTV["--ok-dk"]) >= 4.5);
});

test("wiring: buttons, toggles and orange text use the tokens, never --orange", () => {
  assert.match(rule("\n  .btn{"), /background:var\(--cta\);color:var\(--on-cta\)/);
  assert.match(rule("\n  .btn:hover{"), /background:var\(--cta-hover\)/);
  assert.match(rule("\n  .btn.pay{"), /background:var\(--teal-ink\);color:#fff/);
  assert.match(rule('.sigModeBtn[aria-pressed="true"]{'), /background:var\(--cta\)[^}]*color:var\(--on-cta\)/);
  assert.match(rule(".scope-toggle{"), /color:var\(--cta\)/);
  assert.match(rule(".pm-copy:hover{"), /color:var\(--cta\)/);
  assert.match(rule(".keep-link:hover{"), /color:var\(--cta\)/);
  assert.match(html, /slideBtn\.style\.background=slideMode\?'var\(--cta\)'/);
  // --orange may still draw lines and rings, but no text colour or fill under a
  // label. The one exception is the footer's "Flow" in the FenceFlowApp logo.
  const orangeInk = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => /(^|;)\s*(color|background):\s*var\(--orange\)/.test(m[2]))
    .map((m) => m[1].trim());
  assert.deepEqual(orangeInk, [".foot b span"], "only the logo mark paints with --orange");
  assert.doesNotMatch(html, /\.style\.background\s*=[^;\n]*var\(--orange\)/);
});

test("CANARY: the old pairs fail, so the checks above can fail", () => {
  assert.ok(contrast(WHITE, "#FF5A1F") < 4.5, "white on brand orange");
  assert.ok(contrast(WHITE, "#FF7A45") < 4.5, "white on the old hover");
  assert.ok(contrast(WHITE, "#0E8C7B") < 4.5, "white on the old pay teal");
  assert.ok(contrast("#C43B08", "#0B1220") < 3 + 0.7, "light CTA stands only ~3.6:1 off navy (why the panel overrides)");
});
