// a322 -- the phone's status-bar icons follow the colour of the bar, not the theme.
//
// WHY. Theme.kt paints the status bar with colorScheme.primary (targetSdk 34,
// so window.statusBarColor is honoured) and set the icon polarity with
// `isAppearanceLightStatusBars = !darkTheme`. The light theme's primary is
// deep navy (Graphite40) and the dark theme's is pale graphite (Graphite80),
// so the clock, battery and notification icons were dark-on-navy in light mode
// and light-on-pale in dark mode: hard to read in both.
//
// Gradle can't run in night sessions, so StatusBarIconsTest.kt (the JVM test of
// the same helper) may not have run yet. This test reads the Kotlin sources and
// checks the same facts by computation:
//   1. the SideEffect paints the bar and picks the icons from that one colour,
//      through statusBarWantsDarkIcons, and `!darkTheme` no longer decides them;
//   2. the helper uses the 0.179 luminance crossover (equal black/white WCAG
//      contrast) as a strict "greater than";
//   3. each scheme's actual primary, read from Theme.kt and Color.kt, lands on
//      the side that reads best: light icons on the light theme's bar, dark
//      icons on the dark theme's, and that choice has the higher contrast.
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

const HEX = {};
for (const m of colors.matchAll(/val\s+(\w+)\s*=\s*Color\(0x([0-9A-Fa-f]{8})\)/g)) HEX[m[1]] = m[2].slice(2);

function luminance(hex) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function schemePrimary(name) {
  const body = theme.match(new RegExp(`val\\s+${name}\\s*=\\s*\\w+ColorScheme\\(([\\s\\S]*?)\\n\\)`));
  assert.ok(body, `${name} scheme found in Theme.kt`);
  const p = body[1].match(/(?:^|[\s,(])primary\s*=\s*(\w+)/);
  assert.ok(p, `${name} sets primary`);
  assert.ok(HEX[p[1]], `${p[1]} is defined in Color.kt`);
  return { name: p[1], hex: HEX[p[1]] };
}

test("the bar is painted and its icons chosen from one colour", () => {
  const fx = theme.match(/SideEffect\s*\{([\s\S]*?)\n\s{8}\}/);
  assert.ok(fx, "status bar SideEffect found");
  const body = fx[1];
  assert.match(body, /val\s+bar\s*=\s*colorScheme\.primary\b/);
  assert.match(body, /window\.statusBarColor\s*=\s*bar\.toArgb\(\)/);
  assert.match(body, /isAppearanceLightStatusBars\s*=\s*statusBarWantsDarkIcons\(bar\)/);
  assert.doesNotMatch(body, /isAppearanceLightStatusBars\s*=\s*!?\s*darkTheme/, "the theme flag no longer decides the icons");
  assert.match(theme, /import androidx\.compose\.ui\.graphics\.luminance/);
});

test("the helper uses the 0.179 crossover", () => {
  assert.match(theme, /internal fun statusBarWantsDarkIcons\(bar: Color\): Boolean\s*=\s*bar\.luminance\(\)\s*>\s*0\.179f/);
  // 0.179 really is where black and white text tie on contrast.
  const tie = Math.sqrt(1.05 * 0.05) - 0.05;
  assert.ok(Math.abs(tie - 0.179) < 0.001, `crossover is ${tie}`);
});

test("each theme's real bar colour gets the icons that read best", () => {
  const wantsDark = (hex) => luminance(hex) > 0.179;
  const light = schemePrimary("LightColors");
  const dark = schemePrimary("DarkColors");
  for (const { name, hex } of [light, dark]) {
    const L = luminance(hex);
    const darkIcons = contrast(L, 0), lightIcons = contrast(L, 1);
    assert.equal(wantsDark(hex), darkIcons > lightIcons, `${name} #${hex}: helper picks the higher-contrast icons`);
  }
  assert.equal(wantsDark(light.hex), false, `light theme bar ${light.name} gets light icons`);
  assert.equal(wantsDark(dark.hex), true, `dark theme bar ${dark.name} gets dark icons`);
});
