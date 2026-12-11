// a324 -- the phone's Reports hero band uses named palette ink, and it reads.
//
// WHY. ReportsScreen.kt was the last screen with raw hex colours: the hero
// band's caption, its up/down delta and Color.White, written in the file. The
// backlog asked for "theme roles" instead, but the band is a fixed
// Graphite40 -> Graphite20 gradient in both themes, so a colorScheme role
// (light onSurface = Neutral10) would be dark ink on a dark band. The fix
// moves the four inks into Color.kt as OnSteel / OnSteelMuted / OnSteelUp /
// OnSteelDown, one palette source, the same values as the web's .hero-band.
//
// Gradle can't run in night sessions, so this reads the Kotlin sources and
// computes WCAG contrast on both ends of the gradient.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = resolve(ROOT, "app/src/main/java/com/fenceestimator/app/ui");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const read = (p) => stripComments(readFileSync(p, "utf8"));
const colors = read(resolve(APP, "theme/Color.kt"));
const theme = read(resolve(APP, "theme/Theme.kt"));
const reports = read(resolve(APP, "reports/ReportsScreen.kt"));
const dashboard = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

const HEX = {};
for (const m of colors.matchAll(/val\s+(\w+)\s*=\s*Color\(0x([0-9A-Fa-f]{8})\)/g)) HEX[m[1]] = m[2].slice(2).toUpperCase();

const L = (hex) => {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

function heroBand() {
  const start = reports.indexOf("private fun HeroBand(");
  assert.ok(start > 0, "HeroBand found");
  const end = reports.indexOf("\n}\n", start);
  return reports.slice(start, end);
}

test("ReportsScreen.kt has no raw colour literals left", () => {
  assert.doesNotMatch(reports, /Color\(0x[0-9A-Fa-f]+\)/, "no Color(0x...) in the screen");
  assert.doesNotMatch(reports, /Color\.(White|Black)\b/, "no Color.White / Color.Black in the screen");
});

test("the hero band's text uses the OnSteel palette ink, not theme roles", () => {
  const band = heroBand();
  for (const ink of ["OnSteel", "OnSteelMuted", "OnSteelUp", "OnSteelDown"]) {
    assert.match(band, new RegExp(`\\b${ink}\\b`), `HeroBand uses ${ink}`);
    assert.match(reports, new RegExp(`import com\\.fenceestimator\\.app\\.ui\\.theme\\.${ink}\\n`), `${ink} imported`);
  }
  assert.doesNotMatch(band, /colorScheme\.|\.semantic\b/, "no theme-relative colour on the always-dark band");
  assert.match(band, /Brush\.linearGradient\(listOf\(Graphite40, Graphite20\)\)/, "the band is still the fixed steel gradient");
});

test("every ink on the band clears 4.5:1 on both ends of the gradient", () => {
  const ends = [HEX.Graphite40, HEX.Graphite20];
  for (const ink of ["OnSteel", "OnSteelMuted", "OnSteelUp", "OnSteelDown", "Graphite80"]) {
    assert.ok(HEX[ink], `${ink} defined in Color.kt`);
    for (const bg of ends) {
      const c = contrast(HEX[ink], bg);
      assert.ok(c >= 4.5, `${ink} on #${bg} is ${c.toFixed(2)}:1`);
    }
  }
});

test("CANARY: a light-theme colorScheme role really would fail on the band", () => {
  const light = theme.match(/val\s+LightColors\s*=\s*\w+ColorScheme\(([\s\S]*?)\n\)/);
  assert.ok(light, "LightColors found");
  const onSurface = light[1].match(/\bonSurface\s*=\s*(\w+)/)[1];
  assert.ok(contrast(HEX[onSurface], HEX.Graphite40) < 3, "light onSurface on the band is unreadable");
});

test("the inks match the web's .hero-band, so office and phone look alike", () => {
  const css = (sel) => {
    const m = dashboard.match(new RegExp(`\\.hero-band ${sel.replace(/\./g, "\\.")}\\{[^}]*?color:#([0-9A-Fa-f]{6})`));
    assert.ok(m, `.hero-band ${sel} colour found in dashboard.html`);
    return m[1].toUpperCase();
  };
  assert.equal(HEX.OnSteelMuted, css(".cap"));
  assert.equal(HEX.OnSteelUp, css(".delta.up"));
  assert.equal(HEX.OnSteelDown, css(".delta.down"));
  assert.equal(HEX.OnSteel, "FFFFFF");
});
