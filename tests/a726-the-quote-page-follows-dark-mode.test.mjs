// a726: the customer's quote page follows the phone's dark mode (plan item P2,
// owner's list of 21 Dec, item 3).
//
// quote.html drew its cards, copy buttons, cancel fields and error box in raw
// white and pink, so a customer whose phone is dark got a glaring white page
// under a navy header. Now those are tokens with dark values under
// `@media screen and (prefers-color-scheme:dark)`. a333 measures every filled
// rule in both themes; this file pins what a333 cannot see: the block is
// screen-only (paper stays dark-on-white), the saved copy stays light, the
// signature pads stay white, and the pressed "Slide into place" reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
const rule = (sel) => {
  const i = css.indexOf(sel);
  assert.ok(i !== -1, `rule gone: ${sel}`);
  return css.slice(i, css.indexOf("}", i) + 1);
};
const vars = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));

const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const darkAt = css.indexOf("@media screen and (prefers-color-scheme:dark){");
const DARK = vars(css.slice(darkAt, css.indexOf("}", css.indexOf(":root{", darkAt))));

test("there is a dark scheme, for the screen only, after the light tokens", () => {
  assert.ok(darkAt > css.indexOf(":root{"), "the dark block comes after the light :root (a327 reads the first one)");
  assert.doesNotMatch(css, /@media \(prefers-color-scheme:\s*dark\)/, "a dark block without `screen` would print light ink on paper");
  for (const k of ["--paper", "--surface", "--line", "--text", "--muted", "--ok-dk", "--ok-soft", "--cta", "--on-cta", "--err-bg", "--err-fg"]) {
    assert.ok(DARK[k], `dark ${k}`);
  }
});

test("the light surfaces are tokens now, not white", () => {
  assert.match(rule(".panel{"), /background:var\(--surface\)/);
  assert.match(rule(".pm-copy{"), /background:var\(--surface\)/);
  assert.match(rule("#cancelAsk input,"), /background:var\(--surface\)/);
  assert.match(rule(".err{"), /background:var\(--err-bg\);color:var\(--err-fg\)/);
  const light = vars(rule(":root{"));
  assert.equal(light["--surface"], "#FFFFFF", "the light page looks exactly as before");
  assert.equal(light["--err-bg"], "#FDECEC");
  assert.equal(light["--err-fg"], "#8C1114");
});

test("the dark pairs the page leans on read", () => {
  for (const bg of [DARK["--surface"], DARK["--paper"]]) {
    assert.ok(contrast(DARK["--text"], bg) >= 7, `text on ${bg}`);
    assert.ok(contrast(DARK["--muted"], bg) >= 4.5, `muted on ${bg}`);
    assert.ok(contrast(DARK["--cta"], bg) >= 4.5, `orange words on ${bg}`);
    assert.ok(contrast(DARK["--ok-dk"], bg) >= 4.5, `green words on ${bg}`);
  }
  assert.ok(contrast(DARK["--on-cta"], DARK["--cta"]) >= 4.5, "button label");
  assert.ok(contrast(DARK["--ok-dk"], DARK["--ok-soft"]) >= 4.5, "the thank-you strip");
  assert.ok(contrast(DARK["--err-fg"], DARK["--err-bg"]) >= 4.5, "the error box");
});

test("the Extra work panel's hint, small print and quiet buttons take the page's tokens", () => {
  assert.match(css, /\.panel \.sigHint,\.panel \.co-what small\{color:var\(--muted\)\}/);
  assert.match(css, /\.panel \.btn\.quiet\{color:var\(--muted\);border-color:var\(--line\)\}/);
  assert.match(css, /\.panel \.btn\.quiet:hover\{background:var\(--paper\);color:var\(--text\)\}/);
  assert.match(html, /<div class="panel" id="coSign"/, "the panel is a light .panel");
  // Muted on both surfaces, both schemes.
  const light = vars(rule(":root{"));
  assert.ok(contrast(light["--muted"], "#FFFFFF") >= 4.5);
  assert.ok(contrast(DARK["--muted"], DARK["--surface"]) >= 4.5);
});

test("review, 22 Dec: Pay's hover and the Extra work panel's phone line read in both schemes", () => {
  // Was .btn.pay:hover{background:var(--ok-dk)}: in dark that token is the
  // mint text colour, under a label that stays white (1.8:1).
  const hover = rule(".btn.pay:hover{").match(/background:(#[0-9A-Fa-f]{6})\}/);
  assert.ok(hover, "a literal, the same in both schemes");
  assert.match(rule(".btn.pay{"), /color:#fff/);
  assert.ok(contrast("#FFFFFF", hover[1]) >= 4.5, "white label on the hovered Pay");
  assert.ok(contrast("#FFFFFF", DARK["--ok-dk"]) < 3, "why: the dark token under white would not read");
  // Was inline color:#AEBBCC (the navy approve panel's grey) on a light
  // .panel: 1.9:1 on white, the one line that asks for her phone digits.
  const label = html.match(/<label for="coPhone" style="([^"]*)"/)[1];
  assert.match(label, /color:var\(--muted\)/);
  assert.ok(contrast("#AEBBCC", "#FFFFFF") < 3, "why");
  // ... and its box is drawn like the page's other fields, not the browser's own.
  assert.match(rule("#cancelAsk input,"), /#coPhoneRow input\{[^}]*background:var\(--surface\);color:var\(--text\)/);
  assert.match(html, /<div id="coPhoneRow"[^>]*>\s*<label for="coPhone"[\s\S]{0,300}?<input id="coPhone"/);
});

test("the signature pads stay white, and the saved copy keeps its own light stylesheet", () => {
  assert.match(rule("#sigCanvas{"), /background:#fff/);
  assert.match(rule("#coSigCanvas{"), /background:#fff/);
  assert.match(html, /\+':root\{--line:#E1E5E1;--muted:#5C6672;--text:#11151C;'/);
});

test("the get-a-quote form (lead.html) follows dark mode the same way", () => {
  const lead = readFileSync(new URL("../website/lead.html", import.meta.url), "utf8");
  const lcss = lead.slice(lead.indexOf("<style>"), lead.indexOf("</style>"));
  const at = lcss.indexOf("@media screen and (prefers-color-scheme:dark){");
  assert.ok(at > lcss.indexOf(":root{"), "screen-only dark block after the light tokens");
  const LD = vars(lcss.slice(at, lcss.indexOf("}", lcss.indexOf(":root{", at))));
  const LL = vars(lcss.slice(lcss.indexOf(":root{"), lcss.indexOf("}", lcss.indexOf(":root{"))));
  assert.equal(LL["--surface"], "#FFFFFF", "light unchanged");
  assert.match(lcss, /\.panel\{background:var\(--surface\)/);
  assert.match(lcss, /input,textarea\{[^}]*background:var\(--surface\);color:var\(--text\)/);
  assert.match(lcss, /\.msg\.err\{background:var\(--err-bg\);color:var\(--err-fg\)\}/);
  assert.match(lcss, /\.done\{background:var\(--ok-soft\);border:1px solid var\(--ok-line\);color:var\(--ok\)/);
  assert.match(lcss, /#coLogo\{[^}]*background:#fff/, "the logo keeps its white tile");
  for (const bg of [LD["--surface"], LD["--paper"]]) {
    assert.ok(contrast(LD["--text"], bg) >= 7);
    assert.ok(contrast(LD["--muted"], bg) >= 4.5);
  }
  assert.ok(contrast(LD["--on-cta"], LD["--cta"]) >= 4.5);
  assert.ok(contrast(LD["--ok"], LD["--ok-soft"]) >= 4.5);
  assert.ok(contrast(LD["--err-fg"], LD["--err-bg"]) >= 4.5);
});

test("pressed, Slide into place takes the CTA's own label colour (white on the dark orange is 2.6:1)", () => {
  const pressed = html.match(/slideBtn\.style\.background=slideMode\?'var\(--cta\)':'transparent';\s*slideBtn\.style\.color=slideMode\?'var\(--on-cta\)':'';/g) || [];
  assert.equal(pressed.length, 2, "both places that press it");
  assert.ok(contrast("#FFFFFF", DARK["--cta"]) < 4.5, "why: white would not read");
});
