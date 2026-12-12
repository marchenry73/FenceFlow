// a330 -- index.html's buttons, price flag and coloured words read (WCAG AA).
//
// WHY. Every "Start your free month" button and the "Most fence companies"
// flag were white on the brand orange #FF5A1F: 3.1:1, under AA's 4.5:1 (the
// hover, #FF7A45, 2.6:1). The feature tiles' kickers ("ESTIMATING", 11.5px)
// and the steps' numbers were #FF5A1F words on white or paper (about 3:1), and
// the "NEW" badge was white on teal #0E8C7B (4.2:1).
//
// The fix brings the office's tokens (dashboard.html, a325/a326; quote.html,
// a327; welcome/lead, a328). On white: --cta #C43B08 with white, hover
// #A33006; --teal-ink #0B6E60 for the badge. On the navy hero the deep orange
// would sink into the background, so the hero takes the office's dark pair,
// navy on #FF7A45, as quote.html's approve panel does.
//
// --orange stays #FF5A1F: a239 ties it to the share image, and on navy it
// reads as words (about 5.7:1), so the eyebrows, the headline's orange word and
// the drawing's total keep it. --teal stays the ticks and rules (graphics).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(resolve(ROOT, "website", f), "utf8");
const office = read("dashboard.html");
const page = read("index.html");
const css = page.slice(page.indexOf("<style>"), page.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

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
const L = (hex) => {
  const h = hex.replace("#", "");
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = "#FFFFFF";

const V = vars(rule(":root{"));
const H = vars(rule("\n  .hero{"));
const NAVY = [V["--brand-ink"], V["--ink-2"], V["--ink-3"]];
// Rules whose text colour or fill is the given token.
const paintedWith = (token, props = "color|background") => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
  .filter((m) => new RegExp(`(^|;)\\s*(${props}):\\s*var\\(${token}\\)`).test(m[2]))
  .map((m) => m[1].trim());

test("the light CTA and teal-ink tokens are the office's, and --orange stays the brand mark", () => {
  assert.equal(V["--orange"], "#FF5A1F", "a239 ties --orange to the share image");
  assert.equal(V["--teal"], "#0E8C7B");
  assert.ok(office.includes(`--cta:${V["--cta"]};--on-cta:${V["--on-cta"]};--cta-hover:${V["--cta-hover"]};`),
    "same light CTA tokens as dashboard.html");
  assert.ok(office.includes(`--teal-ink:${V["--teal-ink"]};`), "same --teal-ink as dashboard.html");
  assert.doesNotMatch(css, /--orange-hot/, "the old hover token is gone");
});

test("the hero takes the office's dark CTA pair, and its fill stands off the navy", () => {
  assert.ok(office.includes(`--cta:${H["--cta"]};--on-cta:${H["--on-cta"]};--cta-hover:${H["--cta-hover"]};`),
    "same dark CTA tokens as dashboard.html");
  for (const navy of NAVY) assert.ok(contrast(H["--cta"], navy) >= 3, `hero button fill vs ${navy}`);
});

test("the button and flag labels clear 4.5:1 at rest and on hover, on white and on the hero", () => {
  for (const P of [V, H]) {
    for (const bg of [P["--cta"], P["--cta-hover"]]) {
      assert.ok(contrast(P["--on-cta"], bg) >= 4.5, `label ${P["--on-cta"]} on ${bg}`);
    }
  }
  assert.match(rule("\n  .btn{"), /background:var\(--cta\);color:var\(--on-cta\)/);
  assert.match(rule("\n  .btn:hover{"), /background:var\(--cta-hover\)/);
  assert.match(rule(".price .flag{"), /background:var\(--cta\);color:var\(--on-cta\)/);
  // The outline button still overrides the fill and label everywhere.
  assert.match(rule("\n  .btn-line{"), /background:transparent;[^}]*color:#fff/);
  assert.ok(css.indexOf("\n  .btn-line{") > css.indexOf("\n  .btn{"), ".btn-line comes after .btn");
});

test("--orange paints words only on navy, where it clears 4.5:1", () => {
  assert.deepEqual(paintedWith("--orange", "color"), [".logo span", ".eyebrow", ".hero h1 em"]);
  // The logo and eyebrows sit on the header, the hero's top and section.dark:
  // --brand-ink or --ink-2. The headline's orange word is large text (3:1 bar)
  // wherever the gradient puts it.
  for (const navy of [V["--brand-ink"], V["--ink-2"]]) {
    assert.ok(contrast(V["--orange"], navy) >= 4.5, `--orange words on ${navy}`);
  }
  for (const navy of NAVY) assert.ok(contrast(V["--orange"], navy) >= 3, `headline word on ${navy}`);
  // The drawing's total can sit low in the hero (on a phone), near --ink-3,
  // so it uses the hero's brighter --cta.
  assert.match(rule("\n  .tally .t-total b{"), /color:var\(--cta\)/);
  for (const navy of NAVY) assert.ok(contrast(H["--cta"], navy) >= 4.5, `drawing total on ${navy}`);
  // As a fill it is only the eyebrow's rule, a graphic.
  assert.deepEqual(paintedWith("--orange", "background"), [".eyebrow::before"]);
});

test("words on white and paper use --cta, and the NEW badge sits on --teal-ink", () => {
  assert.match(rule("\n  .kicker{"), /color:var\(--cta\)/);
  assert.match(rule("\n  .stepc::before{"), /color:var\(--cta\)/);
  const tileTint = rule("\n  .tile.big{background").match(/#([0-9A-Fa-f]{6})\)/)[0].slice(0, 7);
  for (const bg of [WHITE, V["--paper"], tileTint]) {
    assert.ok(contrast(V["--cta"], bg) >= 4.5, `--cta words on ${bg}`);
  }
  assert.match(rule("\n  .new{"), /background:var\(--teal-ink\);color:#fff/);
  assert.ok(contrast(WHITE, V["--teal-ink"]) >= 4.5, "badge label");
  // Raw teal is left only for graphics: the ✓ mark (aria-hidden), list rules, borders.
  assert.deepEqual(paintedWith("--teal"), [".versus .yes .mark", ".price li::before"]);
});

test("CANARY: the old pairs fail, so the checks above can fail", () => {
  assert.ok(contrast(WHITE, "#FF5A1F") < 4.5, "white on brand orange");
  assert.ok(contrast(WHITE, "#FF7A45") < 4.5, "white on the old hover");
  assert.ok(contrast("#FF5A1F", WHITE) < 4.5, "brand orange words on white");
  assert.ok(contrast(WHITE, "#0E8C7B") < 4.5, "white on raw teal");
  assert.ok(contrast("#FF5A1F", "#1F2E4A") < 4.5, "brand orange words on the hero's last navy");
  for (const navy of NAVY) {
    assert.ok(contrast(H["--cta"], navy) > contrast(V["--cta"], navy) + 2, `hero fill is brighter on ${navy}`);
  }
});
