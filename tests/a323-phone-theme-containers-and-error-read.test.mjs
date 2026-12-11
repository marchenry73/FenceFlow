// a323 -- the phone theme's dark containers and light error colour are readable.
//
// WHY. Theme.kt's dark scheme used the full-strength accents as containers:
// secondaryContainer #FF5A1F under #FFC49A text (about 2:1) and
// tertiaryContainer #0E8C7B under #A9EEE1 (about 3:1). Every "orange" or "teal"
// card in dark mode (job notes, access requests, locate tickets, the guest
// banner...) had pale text on a loud fill. The light scheme's error red
// #E5484D is 3.9:1 on white, under the 4.5:1 that error text needs.
//
// The fix (Phase 1 of the 2026-12-11 backlog): dark secondaryContainer #3A1E12
// on #FFC49A, dark tertiaryContainer #0E332D on #9EECE0, light error #B42318.
// The dark scheme keeps #E5484D, which reads on its navy surfaces and matches
// the web's --red.
//
// Gradle can't run in night sessions, so this reads the Kotlin sources and
// computes the WCAG contrast of each pair a reader actually sees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const THEME_DIR = resolve(ROOT, "app/src/main/java/com/fenceestimator/app/ui/theme");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const theme = stripComments(readFileSync(resolve(THEME_DIR, "Theme.kt"), "utf8"));
const colors = stripComments(readFileSync(resolve(THEME_DIR, "Color.kt"), "utf8"));

const HEX = { "Color.White": "FFFFFF", "Color.Black": "000000" };
for (const m of colors.matchAll(/val\s+(\w+)\s*=\s*Color\(0x([0-9A-Fa-f]{8})\)/g)) HEX[m[1]] = m[2].slice(2).toUpperCase();

function scheme(name) {
  const body = theme.match(new RegExp(`val\\s+${name}\\s*=\\s*\\w+ColorScheme\\(([\\s\\S]*?)\\n\\)`));
  assert.ok(body, `${name} found in Theme.kt`);
  const out = {};
  for (const m of body[1].matchAll(/(\w+)\s*=\s*([\w.]+)\s*,?/g)) {
    assert.ok(HEX[m[2]], `${name}.${m[1]} = ${m[2]} resolves to a hex in Color.kt`);
    out[m[1]] = HEX[m[2]];
  }
  return out;
}
const L = (hex) => {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const light = scheme("LightColors");
const dark = scheme("DarkColors");

test("the dark containers are the backlog's deep tints, with light text", () => {
  assert.equal(dark.secondaryContainer, "3A1E12");
  assert.equal(dark.onSecondaryContainer, "FFC49A");
  assert.equal(dark.tertiaryContainer, "0E332D");
  assert.equal(dark.onTertiaryContainer, "9EECE0");
});

test("text on a dark container clears AAA (7:1)", () => {
  for (const k of ["secondary", "tertiary"]) {
    const c = contrast(dark[`${k}Container`], dark[`on${k[0].toUpperCase()}${k.slice(1)}Container`]);
    assert.ok(c >= 7, `dark ${k}Container text is ${c.toFixed(2)}:1`);
  }
});

test("CANARY: the old dark containers really failed, so the check can tell", () => {
  assert.ok(contrast("FF5A1F", "FFC49A") < 4.5, "old orange container");
  assert.ok(contrast("0E8C7B", "A9EEE1") < 4.5, "old teal container");
});

test("error text reads on every surface it sits on, in both themes", () => {
  assert.equal(light.error, "B42318", "light error is the deeper red");
  assert.equal(dark.error, "E5484D", "dark error keeps the web's --red");
  for (const [name, s] of [["light", light], ["dark", dark]]) {
    for (const bg of ["surface", "background"]) {
      const c = contrast(s.error, s[bg]);
      assert.ok(c >= 4.5, `${name} error on ${bg} is ${c.toFixed(2)}:1`);
    }
  }
  assert.ok(contrast("E5484D", "FFFFFF") < 4.5, "CANARY: the old light error failed on white");
});

test("ErrorRed itself is unchanged, so it still matches the web's --red", () => {
  assert.equal(HEX.ErrorRed, "E5484D");
});
