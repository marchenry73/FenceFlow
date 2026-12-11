// a336 -- the 3D studio's filled buttons read (AA).
//
// WHY. fence3d.html's pressed tool ("Draw Fence", `button.active`) and any
// `button.primary` were white on brand #FF5A1F (3.1:1), and "Save to Job"
// (`button.teal`) was white on #0E8C7B (4.2:1), both in raw hex. a333 caught
// them (cycle 12). On 11 Dec 2026 (night shift cycle 16) the studio, which is
// always dark, took the office's dark-surface pairs: navy #0B111C on #FF7A45,
// and navy on the dark --teal-ink #2CC4AE. #FF5A1F stays the brand mark
// (wordmark, map pins, drawn shapes). This test pins the tokens, ties them to
// dashboard.html's dark theme so the two can't drift, and checks the fills
// still stand out from the toolbar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const styleOf = (file) => {
  const html = readFileSync(resolve(ROOT, "website", file), "utf8");
  return html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
};
const css = styleOf("fence3d.html");

const lum = (hex) => {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const root = (css.match(/:root\s*\{([^}]*)\}/) || [])[1] || "";
const v = (block, name) => (block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`)) || [])[1];
const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`)) || [])[1] || "";

test("the studio defines both pairs, and each label clears AA on its fill", () => {
  for (const n of ["cta", "on-cta", "teal-ink", "on-teal"]) assert.ok(v(root, n), `--${n} in :root`);
  const cta = ratio(v(root, "on-cta"), v(root, "cta"));
  const teal = ratio(v(root, "on-teal"), v(root, "teal-ink"));
  assert.ok(cta >= 4.5, `label on the orange button ${cta.toFixed(2)}`);
  assert.ok(teal >= 4.5, `label on the teal button ${teal.toFixed(2)}`);
});

test("the fills still stand out from the toolbar and the plain buttons (3:1)", () => {
  for (const surface of ["#0f1826", "#182334"]) {
    for (const n of ["cta", "teal-ink"]) {
      const r = ratio(v(root, n), surface);
      assert.ok(r >= 3, `--${n} against ${surface}: ${r.toFixed(2)}`);
    }
  }
});

test("the pairs are the office's dark ones, so the two pages can't drift", () => {
  const dash = styleOf("dashboard.html");
  const darkBlocks = [...dash.matchAll(/(?:\[data-theme="dark"\]|:root:not\(\[data-theme="light"\]\))[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  const darkVal = (n) => darkBlocks.map((b) => v(b, n)).find(Boolean);
  assert.equal(v(root, "cta").toUpperCase(), (darkVal("cta") || "").toUpperCase(), "dark --cta");
  assert.equal(v(root, "on-cta").toUpperCase(), (darkVal("on-cta") || "").toUpperCase(), "dark --on-cta");
  assert.equal(v(root, "teal-ink").toUpperCase(), (darkVal("teal-ink") || "").toUpperCase(), "dark --teal-ink");
});

test("the button rules use the tokens, and the wordmark keeps the brand orange", () => {
  const active = rule("button.active, button.primary");
  assert.match(active, /background:\s*var\(--cta\)/);
  assert.match(active, /color:\s*var\(--on-cta\)/);
  const teal = rule("button.teal");
  assert.match(teal, /background:\s*var\(--teal-ink\)/);
  assert.match(teal, /color:\s*var\(--on-teal\)/);
  assert.match(rule(".brand"), /color:\s*#ff5a1f/i);
  // The markup the rules dress is still there (a256/a261 pin the rest).
  const html = readFileSync(resolve(ROOT, "website/fence3d.html"), "utf8");
  assert.match(html, /id="btn-draw" class="active"/);
  assert.match(html, /id="btn-save" class="teal"/);
});
