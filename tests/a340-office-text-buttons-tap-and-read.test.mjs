// a340 -- the office's small text buttons are tappable, and the shift
// sheet's Close reads on its navy header.
//
// WHY. `.jt-clear` ("Clear" on the jobs list, "Clear selection" on the batch
// bar) was about 25px tall: 12.5px text with 4px padding, under the 44px
// target for thumbs and gloves. It now has a 44px minimum box, with a -10px
// block margin so the toolbar row does not grow.
//
// The "Correct this shift" sheet's Close also used `.jt-clear`. When a338
// (cycle 18) moved that class to the text-safe --orange-dk #B23800, the Close
// on the sheet's navy header (--brand-ink #0F1826) dropped to about 2.9:1.
// (Brand orange there had been 5.7:1.) It is now the same
// `btn btn-sm btn-ghost` as every other sheet's Close: white on navy.
// 11 Dec 2026, night shift cycle 20.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.replace("#", "").slice(i, i + 2), 16));
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const first = (name) => (html.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];

test(".jt-clear has a 44px tap target that does not grow the row", () => {
  const rule = (css.match(/\.jt-clear\{([^}]*)\}/) || [])[1];
  assert.ok(rule, "the .jt-clear rule exists");
  assert.match(rule, /min-height:44px/);
  assert.match(rule, /min-width:44px/);
  assert.match(rule, /display:inline-flex/);
  assert.match(rule, /align-items:center/);
  // The extra height is handed back, so the toolbar keeps its old height.
  assert.match(rule, /margin-top:-10px/);
  assert.match(rule, /margin-bottom:-10px/);
  // A `margin:` shorthand here would lose to .jb .spacer anyway, but it would
  // read as if it reset margin-left. Keep it to the two block sides.
  assert.doesNotMatch(rule, /(?:^|[;{\s])margin:/);
  assert.match(css, /\.jb \.spacer\{margin-left:auto\}/);
  // The two buttons that keep the class.
  assert.match(html, /<button class="jt-clear" id="jobsClear"/);
  assert.match(html, /<button class="jt-clear spacer" id="jobSelClear"/);
});

test("no .jt-clear sits on a navy sheet header", () => {
  // --orange-dk on the navy bar is the bug this guards against.
  const ink = first("orange-dk"), navy = first("brand-ink");
  assert.ok(ratio(ink, navy) < 4.5, `--orange-dk ${ink} on ${navy} would fail`);
  for (const head of html.match(/<div class="sheet-head">[\s\S]*?<\/div>/g) || []) {
    assert.doesNotMatch(head, /class="jt-clear/, head.slice(0, 120));
  }
  assert.match(html, /<button class="btn btn-sm btn-ghost" id="fixTimeClose" type="button" data-t="fixTimeCloseBtn">Close<\/button>/);
  // The ghost button on the header is white text on the navy.
  assert.match(css, /\.sheet-head \.btn-ghost\{[^}]*color:#fff/);
  assert.ok(ratio("#FFFFFF", navy) >= 4.5);
});
