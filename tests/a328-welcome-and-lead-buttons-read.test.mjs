// a328 -- welcome.html's and lead.html's buttons and coloured words read (WCAG AA).
//
// WHY. Both pages' main button ("Send" on the homeowner's lead form; every
// step's Continue / Choose plan on the new customer's welcome) was white on the
// brand orange #FF5A1F: 3.1:1, under AA's 4.5:1 (welcome's hover, #FF7A45, was
// 2.6:1). Welcome's current-step label and agreement headings were #FF5A1F text
// (3.1:1), and its done-step label and "saved" message were teal #0E8C7B text
// (4.2:1 on white, less on the done step's tint).
//
// The fix brings the office's tokens (dashboard.html, a325/a326; quote.html,
// a327): --cta #C43B08 with white, hover #A33006; --teal-ink #0B6E60 for teal
// words. --orange stays the brand mark and --teal the ticks and rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(resolve(ROOT, "website", f), "utf8");
const office = read("dashboard.html");
const cssOf = (html) => html.slice(html.indexOf("<style>"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
const PAGES = { welcome: cssOf(read("welcome.html")), lead: cssOf(read("lead.html")) };

function rule(css, opener) {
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

for (const [name, css] of Object.entries(PAGES)) {
  const V = vars(rule(css, ":root{"));

  test(`${name}: the CTA pair is the office's light pair, and --orange stays the brand mark`, () => {
    assert.equal(V["--orange"], "#FF5A1F");
    assert.ok(office.includes(`--cta:${V["--cta"]};--on-cta:${V["--on-cta"]};--cta-hover:${V["--cta-hover"]};`),
      "same light CTA tokens as dashboard.html");
    assert.doesNotMatch(css, /--orange-(hot|dk)/, "the old hover tokens are gone");
  });

  test(`${name}: the button label clears 4.5:1 at rest and on hover`, () => {
    for (const bg of [V["--cta"], V["--cta-hover"]]) {
      assert.ok(contrast(V["--on-cta"], bg) >= 4.5, `label on ${bg}`);
    }
    assert.match(rule(css, "\n  .btn{"), /background:var\(--cta\);color:var\(--on-cta\)/);
    assert.match(rule(css, "\n  .btn:hover{"), /background:var\(--cta-hover\)/);
  });

  test(`${name}: no text or label fill paints with --orange except the logo mark`, () => {
    const orangeInk = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter((m) => /(^|;)\s*(color|background):\s*var\(--orange\)/.test(m[2]))
      .map((m) => m[1].trim());
    assert.deepEqual(orangeInk, [name === "lead" ? ".foot b span" : ".logo span"]);
  });
}

test("welcome: orange and teal words use the ink tokens and clear 4.5:1 on their surfaces", () => {
  const css = PAGES.welcome;
  const V = vars(rule(css, ":root{"));
  assert.equal(V["--teal"], "#0E8C7B", "teal stays the ticks' and rules' colour");
  assert.ok(office.includes(`--teal-ink:${V["--teal-ink"]};`), "same --teal-ink as dashboard.html");
  assert.match(rule(css, ".step.on b{"), /color:var\(--cta\)/);
  assert.match(rule(css, ".terms h3{"), /color:var\(--cta\)/);
  assert.match(rule(css, ".step.done b{"), /color:var\(--teal-ink\)/);
  assert.match(rule(css, ".msg.ok{"), /color:var\(--teal-ink\)/);
  const doneTint = rule(css, ".step.done{").match(/background:(#[0-9A-Fa-f]{6})/)[1];
  const termsBg = rule(css, ".terms{").match(/background:(#[0-9A-Fa-f]{6})/)[1];
  for (const bg of [WHITE, V["--paper"], termsBg]) {
    assert.ok(contrast(V["--cta"], bg) >= 4.5, `--cta words on ${bg}`);
  }
  for (const bg of [WHITE, V["--paper"], doneTint]) {
    assert.ok(contrast(V["--teal-ink"], bg) >= 4.5, `--teal-ink words on ${bg}`);
  }
  // No text colour is the raw teal any more (the done tick and plan rules are graphics).
  const tealInk = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => /(^|;)\s*color:\s*var\(--teal\)/.test(m[2]))
    .map((m) => m[1].trim());
  assert.deepEqual(tealInk, [".step.done::after"], "only the ✓ glyph (a graphic, 3:1 bar) is raw teal");
});

test("CANARY: the old pairs fail, so the checks above can fail", () => {
  assert.ok(contrast(WHITE, "#FF5A1F") < 4.5, "white on brand orange");
  assert.ok(contrast(WHITE, "#FF7A45") < 4.5, "white on welcome's old hover");
  assert.ok(contrast("#0E8C7B", "#F1F9F6") < 4.5, "old teal on the done step's tint");
});
