// a372 -- the Payment methods panel has one filled button: Save.
//
// WHY. "One primary CTA per screen" (Phase 2). Settings > Payment methods
// drew every "Other ways to pay" row's Remove, the "Add a way to pay" button
// and "Save payment methods" all as filled orange .btn. With three custom
// rows that is five orange buttons in one column, and the loudest thing on
// the panel was Remove. Add and Remove are now outlined (.btn-ghost, which
// uses --text / --line / --paper, so it follows light and dark); Save stays
// the one filled button. Both places that draw a row (renderOtherMethods and
// the Add handler) are covered, so a row added by hand matches a stored one.
// 11 Dec 2026, night shift cycle 52.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

const classesOf = (tag) => ((tag.match(/\bclass="([^"]*)"/) || [])[1] || "").split(/\s+/).filter(Boolean);
const isFilled = (cls) => cls.includes("btn") && !cls.some((c) => /^btn-(ghost|grey|danger)$/.test(c));

// The panel's static markup, from its "Other ways to pay" heading to Save.
function panelSlice(src) {
  const a = src.indexOf('data-t="payMethOtherHead"');
  const b = src.indexOf('id="savePayMethods"');
  assert.ok(a > 0 && b > a, "payment methods panel markup not found");
  return src.slice(a, src.indexOf("</button>", b) + 9);
}

test("Save payment methods is still the filled primary button", () => {
  const tag = html.match(/<button\b[^>]*id="savePayMethods"[^>]*>/)[0];
  assert.ok(isFilled(classesOf(tag)), tag);
});

test("Add a way to pay is outlined, not filled", () => {
  const tag = html.match(/<button\b[^>]*id="pm_other_add"[^>]*>/)[0];
  const cls = classesOf(tag);
  assert.ok(cls.includes("btn") && cls.includes("btn-ghost"), tag);
});

test("every drawn Remove button is outlined (stored rows and hand-added rows)", () => {
  const tags = html.match(/<button\b[^>]*data-pm-other-del=[^>]*>/g) || [];
  assert.equal(tags.length, 2, "expected the two row templates");
  for (const t of tags) {
    const cls = classesOf(t);
    assert.ok(cls.includes("btn") && cls.includes("btn-ghost"), t);
    assert.match(t, /type="button"/, t);
  }
});

test("the static panel shows exactly one filled button", () => {
  const tags = panelSlice(html).match(/<button\b[^>]*>/g) || [];
  const filled = tags.filter((t) => isFilled(classesOf(t)));
  assert.equal(filled.length, 1, filled.join("\n"));
  assert.match(filled[0], /id="savePayMethods"/);
});

test("btn-ghost draws with theme tokens only (light and dark follow)", () => {
  const rule = html.match(/\n\s*\.btn-ghost\{([^}]*)\}/)[1];
  assert.match(rule, /color:var\(--text\)/);
  assert.match(rule, /border:1px solid var\(--line\)/);
  assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b/i);
});

test("a planted filled Remove is caught", () => {
  const planted = html.replace(
    'class="btn btn-ghost" type="button" data-pm-other-del="${i}"',
    'class="btn" type="button" data-pm-other-del="${i}"');
  assert.notEqual(planted, html);
  const tags = planted.match(/<button\b[^>]*data-pm-other-del=[^>]*>/g);
  assert.ok(tags.some((t) => isFilled(classesOf(t))));
});
