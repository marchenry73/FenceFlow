// a344 -- on a phone every office filter chip is a 44px target.
//
// WHY. `.chip` is a <button> (the jobs list's status and view filters, the
// bell's filters, Reports' and Time's range presets and category tabs, the
// calendar's unscheduled jobs). At 12-13px text with 4-6px padding they were
// about 25-29px tall, under the 44-48px rule for thumbs and gloves. a341 gave
// `.btn` a 44px floor below 640px; chips aren't `.btn`, so they missed it.
//
// Below 640px (screen only) `.chip` gets the same 44px min-height and
// min-width, in the same block. Desktop keeps its sizes. An invisible larger
// hit area was ruled out: chips sit 4-6px apart, so the areas would overlap.
// 11 Dec 2026, night shift cycle 24.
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
const rule = (block, sel) => (block.match(new RegExp(`(?:^|[{}\\s])${sel.replace(/[.#]/g, "\\$&")}\\{([^}]*)\\}`)) || [])[1];
const px = (decl, prop) => Number((decl.match(new RegExp(`(?:^|;)\\s*${prop}:(\\d+)px`)) || [])[1]);

test("every .chip is at least 44 x 44px on a phone", () => {
  const chip = rule(phoneBlock(), ".chip");
  assert.ok(chip, ".chip rule inside the phone block");
  assert.equal(px(chip, "min-height"), 44);
  assert.equal(px(chip, "min-width"), 44);
  // A floor only: no fixed height or nowrap, so es/fr labels still wrap.
  assert.doesNotMatch(chip, /(?:^|;)\s*(?:height|max-height|white-space):/);
});

test("desktop chips keep their sizes", () => {
  const outside = css.replace(phoneBlock(), "");
  assert.doesNotMatch(outside, /\.chip\{[^}]*min-(?:height|width)/);
  assert.match(css, /\.chip\{border-radius:6px;padding:6px 12px;/);
});

test("every .chip is a button, so the floor only grows things you can tap", () => {
  const tags = [
    ...html.matchAll(/<(\w+)[^>]*\bclass="chip(?:\s[^"]*)?"/g),
    ...html.matchAll(/'<(\w+) class="chip'/g),
  ].map((m) => m[1]);
  assert.ok(tags.length >= 15, `found ${tags.length} chips`);
  for (const t of tags) assert.equal(t, "button");
  // Chips built in script with className are made with createElement('button').
  for (const m of html.matchAll(/(\w+)\.className = 'chip'/g)) {
    const before = html.slice(Math.max(0, m.index - 400), m.index);
    assert.match(before, new RegExp(`${m[1]} = document\\.createElement\\('button'\\)`), "chip via className is a button");
  }
});
