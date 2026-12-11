// a341 -- on a phone every office button is a 44px target.
//
// WHY. `.btn-sm` (6px padding, 13px text) was about 28px tall and a plain
// `.btn` about 38px, under the 44-48px rule for thumbs and gloves. `.btn-sm`
// is every sheet's Close and most toolbar buttons (about 200 uses). The bell
// and the calendar's arrows were narrower than 44px too.
//
// Below 640px (screen only) `.btn` gets a 44px min-height and min-width.
// The top bar and the sheets' title bars give the height back in padding,
// so the top bar stays 56px (the sticky `.filters{top:57px}` still holds)
// and the drawer button grows to 44px and re-centres. `a.btn` turns
// inline-flex so its label is centred in the taller box. Desktop is untouched.
// 11 Dec 2026, night shift cycle 21.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

// The phone block that carries the .btn floor (balanced-brace walk).
function phoneBlock() {
  const at = css.search(/@media screen and \(max-width:640px\)\{\s*\.btn\{min-height:44px/);
  assert.ok(at >= 0, "the phone block with the .btn floor exists");
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error("unbalanced block");
}
const rule = (block, sel) => (block.match(new RegExp(`(?:^|[{}\\s])${sel.replace(/[.#]/g, "\\$&")}\\{([^}]*)\\}`)) || [])[1];
const px = (decl, prop) => Number((decl.match(new RegExp(`(?:^|;)\\s*${prop}:(\\d+)px`)) || [])[1]);

test("every .btn is at least 44 x 44px on a phone, and only on a phone", () => {
  const block = phoneBlock();
  const btn = rule(block, ".btn");
  assert.equal(px(btn, "min-height"), 44);
  assert.equal(px(btn, "min-width"), 44);
  // Links styled as buttons centre their label in the taller box.
  assert.match(rule(block, "a.btn"), /display:inline-flex;align-items:center;justify-content:center/);
  // Desktop keeps its sizes: no floor outside the phone block.
  const outside = css.replace(block, "");
  assert.doesNotMatch(outside, /\.btn(?:-sm)?\{[^}]*min-height/);
  assert.match(css, /\.btn-sm\{padding:6px 12px;font-size:13px\}/);
  // Every .btn-sm is also a .btn, so the floor reaches all of them.
  for (const cls of html.match(/class="[^"]*\bbtn-sm\b[^"]*"/g) || []) {
    assert.match(cls, /\bbtn\b(?!-)/, cls);
  }
});

test("the top bar stays 56px and the sticky filters still sit under it", () => {
  const block = phoneBlock();
  const head = rule(block, "header");
  const bar = px(head, "padding-top") + 44 + px(head, "padding-bottom");
  assert.equal(bar, 56);
  assert.match(css, /header\{[^}]*min-height:56px/);
  assert.match(css, /\.filters\{top:57px\}/);
  // The drawer button floats over the bar: 44px, centred in the 56px bar.
  const menu = rule(block, "#officeMenuBtn");
  assert.equal(px(menu, "width"), 44);
  assert.equal(px(menu, "height"), 44);
  assert.equal(px(menu, "top") * 2 + 44, 56);
  // It still fits inside the room the bar leaves for it (left:12px).
  assert.match(css, /body\.signed-in header\{padding-left:62px\}/);
  assert.ok(12 + 44 <= 62);
});

test("a sheet's title bar gives the Close's extra height back", () => {
  const sh = rule(phoneBlock(), ".sheet-head");
  assert.equal(px(sh, "padding-top") + 44 + px(sh, "padding-bottom"), 56);
  assert.equal(px(sh, "min-height"), 56);
  // Only the block sides change; the 18px side padding stays.
  assert.doesNotMatch(sh, /(?:^|;)\s*padding:/);
  assert.match(css, /\.sheet-head\{[^}]*padding:14px 18px/);
});
