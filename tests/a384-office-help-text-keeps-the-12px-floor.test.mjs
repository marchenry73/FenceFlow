// a384 -- office help text keeps the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a383
// (cycles 60-63) brought badges, table headers and KPI labels up to it. Help
// text was next: `.hint` (the Reports "tap a bar" line), `.pm-hint` (the notes
// under each Payment methods box) and the ten inline notes in Settings that
// explain what a box reaches (the gate rate, overtime, crew pace, logo, brand
// colour, tools list and owner-only notes) were all 11px. These are the longest
// sentences in the office and the ones an owner most needs to read before they
// save, so on 11 Dec 2026 (night shift cycle 64) they all went to 12px. They
// stay in the muted ink, which is what keeps them quieter than the field label.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const NOTE_KEYS = [
  "settingsCompanyOwnerOnly", "settingsEmailNote", "settingsEmailOwnerOnly",
  "settingsGateRateNote", "settingsOtNote", "settingsPaceNote", "settingsLogoNote",
  "settingsBrandColorNote", "settingsToolsNote",
];

// Rules whose selector ends in `.hint` or `.pm-hint`.
function hintRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => /\.(pm-)?hint$/.test(s.trim())));
}

function smallHintRules(src) {
  return hintRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

// Inline muted notes (`style="...font-size:Npx;color:var(--muted)..."`) under N px.
function smallInlineNotes(src) {
  return [...src.matchAll(/style="[^"]*font-size:\s*([\d.]+)px;\s*color:var\(--muted\)[^"]*"[^>]*>/g)]
    .filter((m) => Number(m[1]) < 12)
    .map((m) => m[0]);
}

test(".hint and .pm-hint are 12px and stay muted", () => {
  assert.match(css, /\.hint\{font-size:12px;color:var\(--muted\);margin-top:6px\}/);
  assert.match(css, /\.pm-hint\{display:block;font-size:12px;color:var\(--muted\);margin-top:4px\}/);
});

test("no .hint / .pm-hint rule sets a font under 12px", () => {
  assert.ok(hintRules(css).length >= 2, `found ${hintRules(css).length} hint rules`);
  assert.deepEqual(smallHintRules(css).map((r) => r.sel), []);
});

test("every Settings note is 12px muted text", () => {
  for (const key of NOTE_KEYS) {
    const tag = html.match(new RegExp(`<(?:p|span)[^>]*data-t="${key}"[^>]*>`));
    assert.ok(tag, `${key} is still in the page`);
    assert.match(tag[0], /font-size:12px;color:var\(--muted\)/, key);
  }
  const logoOwner = html.match(/<p id="s_logoOwnerNote"[^>]*>/);
  assert.ok(logoOwner);
  assert.match(logoOwner[0], /display:none;font-size:12px;color:var\(--muted\)/);
});

test("no inline muted note in the Settings panel sets a font under 12px", () => {
  const start = html.indexOf('id="s_companyOwnerNote"');
  const end = html.indexOf('data-t="settingsToolsNote"');
  assert.ok(start > 0 && end > start);
  assert.deepEqual(smallInlineNotes(html.slice(start - 40, end + 400)), []);
});

test("CANARY: planted small help text would be caught, a bigger one would not", () => {
  assert.equal(smallHintRules(css + "\n#tab-x .hint{font-size:11px}").length, 1);
  assert.equal(smallHintRules(css + "\n.pm-hint{font-size:10.5px}").length, 1);
  assert.equal(smallHintRules(css + "\n.hint-box{font-size:9px}").length, 0);
  assert.equal(smallInlineNotes('<p style="font-size:11px;color:var(--muted);margin:0">').length, 1);
  assert.equal(smallInlineNotes('<p style="font-size:13px;color:var(--muted)">').length, 0);
});
