// a385 -- office field labels keep the 12px text floor.
//
// WHY. The owner's Phase 2 rule is a 12px minimum font in the office. a380-a384
// (cycles 60-64) brought badges, table headers, KPI labels and help text up to
// it. Field labels were next: the base `label` rule sits over every box in the
// office (the new-job wizard, the job sheet, Settings, Team, Catalog) and was
// 11px, and the Inbox's "Assigned:" prefix (`.mr-assign label`) was 11px too. On
// 11 Dec 2026 (night shift cycle 65) both went to 12px. Uppercase, letter
// spacing and the muted ink are what keep a label quieter than the value typed
// under it, so those stay. Class-named captions such as `.axis-label` and
// `.jh-label` are other layouts with their own slices, and are not matched here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

// Rules where one selector's last compound is the `label` element (with or
// without pseudo-classes / pseudo-elements), e.g. `label`, `.mr-assign label`.
function labelRules(src) {
  return [...src.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1].trim(), dec: m[2] }))
    .filter((r) => r.sel.split(",").some((s) => /(^|[\s>+~])label(::?[\w-]+(\([^)]*\))?)*$/.test(s.trim())));
}

function smallLabelRules(src) {
  return labelRules(src).filter((r) => {
    const f = r.dec.match(/font-size:\s*([\d.]+)px/);
    return f && Number(f[1]) < 12;
  });
}

function smallInlineLabels(src) {
  return [...src.matchAll(/<label\b[^>]*style="[^"]*font-size:\s*([\d.]+)px[^"]*"/g)]
    .filter((m) => Number(m[1]) < 12)
    .map((m) => m[0]);
}

test("the base field label is 12px and keeps its quiet look", () => {
  assert.match(css, /(^|\n)\s*label\{display:block;font-size:12px;font-weight:600;margin:10px 0 4px;color:var\(--muted\);text-transform:uppercase;letter-spacing:\.4px\}/);
});

test("the Inbox's Assigned: prefix is 12px and still reads as a prefix", () => {
  assert.match(css, /\.mr-assign label\{margin:0;font-size:12px;text-transform:uppercase;letter-spacing:\.4px\}/);
  assert.match(css, /\.mr-assign label::after\{content:":"\}/);
});

test("no label rule sets a font under 12px", () => {
  assert.ok(labelRules(css).length >= 5, `found ${labelRules(css).length} label rules`);
  assert.deepEqual(smallLabelRules(css).map((r) => r.sel), []);
});

test("no <label> in the page or its scripts sets an inline font under 12px", () => {
  assert.deepEqual(smallInlineLabels(html), []);
});

test("CANARY: planted small labels would be caught, class-named captions would not", () => {
  assert.equal(smallLabelRules(css + "\n#wiz label{font-size:11px}").length, 1);
  assert.equal(smallLabelRules(css + "\n.x label:hover{font-size:10.5px}").length, 1);
  assert.equal(smallLabelRules(css + "\n.chart .axis-label{font-size:11px}").length, 0);
  assert.equal(smallLabelRules(css + "\n.jh-label{font-size:10.5px}").length, 0);
  assert.equal(smallInlineLabels('<label for="x" style="margin:0;font-size:11px">').length, 1);
  assert.equal(smallInlineLabels('<label style="font-size:13px">').length, 0);
});
