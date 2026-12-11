// a326 -- teal TEXT and the light "Sent" status pill read at AA in the office.
//
// WHY. dashboard.html's --teal (#0E8C7B, the phone's SteelTeal40, pinned by
// a241) gives 4.2:1 on white. That is fine for fills and icons (3:1), but
// the calendar's 10.5px hours figure and the Billing "Your plan" label were
// teal TEXT, under WCAG AA's 4.5:1. Text now takes --teal-ink: #0B6E60 in
// light, #2CC4AE in both dark blocks. The light .pill.SENT was #B23800 on
// #FFC49A (3.9:1 at 11.5px); it is now #8A4B00 on #FEF3DC.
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
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("--teal keeps the phone's SteelTeal40 value (brand parity, a241)", () => {
  assert.equal(LIGHT["--teal"], "#0E8C7B");
});

test("light --teal-ink clears 4.5:1 on the surfaces it sits on", () => {
  assert.equal(LIGHT["--teal-ink"], "#0B6E60");
  for (const bg of ["--surface", "--paper", "--bg"]) {
    assert.ok(LIGHT[bg], `light ${bg} is set`);
    assert.ok(contrast(LIGHT["--teal-ink"], LIGHT[bg]) >= 4.5, `teal-ink on light ${bg}`);
  }
});

test("both dark blocks carry the same --teal-ink and it clears 4.5:1", () => {
  for (const [name, t] of [["prefers-color-scheme", DARK_MEDIA], ['data-theme="dark"', DARK_PICKED]]) {
    assert.equal(t["--teal-ink"], "#2CC4AE", `${name} --teal-ink`);
    for (const bg of ["--surface", "--paper", "--bg"]) {
      assert.ok(t[bg], `${name} ${bg} is set`);
      assert.ok(contrast(t["--teal-ink"], t[bg]) >= 4.5, `${name}: teal-ink on ${bg}`);
    }
  }
});

test("teal text uses --teal-ink: calendar hours and the Billing 'Your plan' label", () => {
  assert.match(css, /\.cal \.dnum \.hrs\{[^}]*color:var\(--teal-ink\)/);
  assert.match(html, /font-weight:700;color:var\(--teal-ink\);padding:9px 0">\$\{uiIcon\('check'\)\}\$\{esc\(tr\('billYourPlanWord'\)\)\}/);
});

test("light .pill.SENT reads at AA; the dark pills are unchanged and read too", () => {
  const light = css.match(/\n\s*\.pill\.SENT\{background:(#[0-9A-Fa-f]{6});color:(#[0-9A-Fa-f]{6})\}/);
  assert.ok(light, "light .pill.SENT rule found");
  assert.deepEqual([light[1].toUpperCase(), light[2].toUpperCase()], ["#FEF3DC", "#8A4B00"]);
  assert.ok(contrast(light[2], light[1]) >= 4.5, "light SENT label");
  const dark = [...css.matchAll(/\.pill\.SENT\{background:(#[0-9A-Fa-f]{6});color:(#[0-9A-Fa-f]{6})\}/g)].slice(1);
  assert.equal(dark.length, 2, "both dark SENT rules found");
  for (const m of dark) assert.ok(contrast(m[2], m[1]) >= 4.5, `dark SENT ${m[1]}/${m[2]}`);
});

test("CANARY: the old values really failed", () => {
  assert.ok(contrast("#0E8C7B", "#FFFFFF") < 4.5, "old teal text on white");
  assert.ok(contrast("#B23800", "#FFC49A") < 4.5, "old light SENT pill");
});
