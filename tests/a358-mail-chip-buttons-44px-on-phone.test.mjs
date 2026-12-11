// a358 -- on a phone the mail chips' buttons are 44px targets.
//
// WHY. Every `.mail-chip` carries a button: the x that unlinks a job from a
// conversation, takes a label off it, drops the composer's job, or (in
// Settings) deletes a label; and a job chip's name, which opens the job. The x
// was a 14px glyph with `padding:0 0 0 4px` and the name 11px text, roughly
// 14-18px targets, far under the 44-48px rule. a341/a344 gave `.btn` and
// `.chip` a 44px floor below 640px; mail chips are neither, so they missed it.
//
// Same block, same method as a344: a floor on the buttons themselves, not an
// invisible bigger hit area (chips sit 4-6px apart, so areas would overlap).
// The Settings label list wraps with a gap so taller pills never touch.
// Desktop is unchanged. 11 Dec 2026, night shift cycle 38.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");

function phoneBlock() {
  const at = css.search(/@media screen and \(max-width:640px\)\{\s*\.btn\{min-height:44px/);
  assert.ok(at >= 0, "a341's phone block exists");
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  throw new Error("unbalanced block");
}
const esc = (s) => s.replace(/[.#]/g, "\\$&");
const rule = (block, sel) => (block.match(new RegExp(`(?:^|[{}\\s])${esc(sel)}\\{([^}]*)\\}`)) || [])[1];
const px = (decl, prop) => Number((decl.match(new RegExp(`(?:^|;)\\s*${prop}:(-?\\d+)px`)) || [])[1]);

test("the chip x is at least 44 x 44px on a phone and sits at the pill's edge", () => {
  const x = rule(phoneBlock(), ".mail-chip .chip-x");
  assert.ok(x, ".mail-chip .chip-x rule inside the phone block");
  assert.equal(px(x, "min-height"), 44);
  assert.equal(px(x, "min-width"), 44);
  // It absorbs the pill's 8px right padding rather than adding to it.
  assert.equal(px(x, "margin-right"), -8);
  assert.match(css, /\.mail-chip\{[^}]*padding:1px 8px/);
});

test("a job chip's name (opens the job) is 44px tall on a phone", () => {
  const l = rule(phoneBlock(), ".mail-chip .linkish");
  assert.ok(l, ".mail-chip .linkish rule inside the phone block");
  assert.equal(px(l, "min-height"), 44);
  // A floor only: es/fr job names still wrap rather than clip.
  assert.doesNotMatch(l, /(?:^|;)\s*(?:height|max-height|white-space):/);
});

test("the Settings label list wraps with a gap, so taller pills never touch", () => {
  const box = rule(phoneBlock(), "#mlb_list");
  assert.ok(box, "#mlb_list rule inside the phone block");
  assert.match(box, /display:flex/);
  assert.match(box, /flex-wrap:wrap/);
  assert.ok(px(box, "gap") >= 4);
  // The reader's two chip rows already wrap with a gap.
  assert.match(css, /\.mr-labels\{[^}]*flex-wrap:wrap;gap:6px/);
  assert.match(css, /\.mr-jobs\{[^}]*flex-wrap:wrap;gap:6px/);
});

test("desktop keeps the small chips", () => {
  const outside = css.replace(phoneBlock(), "");
  assert.match(outside, /\.mail-chip \.chip-x\{[^}]*padding:0 0 0 4px/);
  assert.doesNotMatch(outside, /\.mail-chip \.(?:chip-x|linkish)\{[^}]*min-(?:height|width)/);
});

test("every chip-x is a button inside a .mail-chip, so the floor reaches all four", () => {
  const xs = [...html.matchAll(/<button type="button" class="chip-x"/g)];
  assert.equal(xs.length, 4, `found ${xs.length} chip-x buttons`);
  for (const m of xs) {
    const before = html.slice(Math.max(0, m.index - 600), m.index);
    assert.match(before, /<span class="mail-chip/, "chip-x sits in a mail-chip");
  }
  // Colour stays a theme token, so dark mode follows.
  assert.match(css, /\.mail-chip \.chip-x\{[^}]*color:var\(--muted\)/);
});
