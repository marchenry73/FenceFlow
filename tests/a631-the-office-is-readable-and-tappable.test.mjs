// Three things a look through every office screen found: confirmations opened
// in the corner, names on calendar chips were too faint, and tapping a field's
// title did nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const page = readFileSync(join(ROOT, "website", "dashboard.html"), "utf8").replace(/\r\n/g, "\n");

test("the reset that clears every margin gives dialogs their centring back", () => {
  const reset = page.indexOf("*{box-sizing:border-box;margin:0;padding:0}");
  const back = page.indexOf("dialog{margin:auto}");
  assert.ok(reset > 0 && back > reset);
  assert.doesNotMatch(page.match(/<dialog id="askDialog"[^>]*>/)[0], /margin/);
});

const contrastOnWhite = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

test("a white name can be read on every calendar colour, in both themes", () => {
  assert.ok(contrastOnWhite("#eb6834") < 4.5, "the measure itself no longer tells them apart");
  const table = page.match(/const CAL_STAGE = \{\n([\s\S]*?)\n\};/)[1].split("\n");
  assert.equal(table.length, 8);
  const colours = table.map(l => l.match(/'([^']+)',$/)[1]);
  for (const c of colours) {
    assert.match(c, /^#[0-9a-f]{6}$/i, "a theme colour turns pale in the dark: " + c);
    assert.ok(contrastOnWhite(c) >= 4.5, c + " is " + contrastOnWhite(c).toFixed(2));
  }
  assert.equal(new Set(colours).size, 8, "two stages share a colour");
});

for (const [file, least] of [["dashboard.html", 190], ["admin.html", 20]]) test("a field's title belongs to its box: " + file, () => {
  const page = readFileSync(join(ROOT, "website", file), "utf8");
  const loose = [...page.matchAll(/<label(?![^>]*\bfor=)[^>]*>(?:(?!<\/label>|<input|<select|<textarea)[\s\S])*<\/label>\s*<(?:input|select|textarea)\b[^>]*?\bid="([\w-]+)"/g)];
  assert.deepEqual(loose.map(m => m[1]), []);
  const ids = [...page.matchAll(/<label[^>]*\bfor="([\w-]+)"/g)].map(m => m[1]);
  assert.ok(ids.length > least);
  assert.equal(new Set(ids).size, ids.length, "two titles point at one box");
});
