// a374 -- Catalog's "Change prices by %" box has one filled button: Apply.
//
// WHY. "One primary CTA per screen" (Phase 2), the next pair from the
// cycle 52 audit. Preview and Apply were both filled orange side by side.
// The flow is Preview -> Apply, and Apply is the commit, so Apply stays the
// filled button (disabled, so dimmed, until a preview exists for these exact
// settings; a117 pins that) and Preview is outlined (.btn-ghost, theme tokens,
// the same look as the Catalog toolbar's Clear / Download CSV right above).
// Ids, strings and handlers are unchanged.
// 11 Dec 2026, night shift cycle 54.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

const classesOf = (tag) => ((tag.match(/\bclass="([^"]*)"/) || [])[1] || "").split(/\s+/).filter(Boolean);
const isFilled = (cls) => cls.includes("btn") && !cls.some((c) => /^btn-(ghost|grey|danger)$/.test(c));
const tagOf = (src, id) => {
  const m = src.match(new RegExp(`<button\\b[^>]*id="${id}"[^>]*>`));
  assert.ok(m, `button #${id} not found`);
  return m[0];
};

// The box's static markup, from its opening div to the end of its Undo button.
function boxSlice(src) {
  const a = src.indexOf('<div id="catBulkBox"');
  const b = src.indexOf('id="catBulkUndo"', a);
  assert.ok(a > 0 && b > a, "catBulkBox markup not found");
  return src.slice(a, src.indexOf("</button>", b) + 9);
}

test("Apply is still the filled primary and still starts disabled", () => {
  const tag = tagOf(html, "catBulkApply");
  assert.ok(isFilled(classesOf(tag)), tag);
  assert.match(tag, /\bdisabled\b/, tag);
});

test("Preview is outlined, keeps its id, label key and type", () => {
  const tag = tagOf(html, "catBulkPreview");
  const cls = classesOf(tag);
  assert.ok(cls.includes("btn") && cls.includes("btn-sm") && cls.includes("btn-ghost"), tag);
  assert.match(tag, /data-t="catBulkPreviewBtn"/);
  assert.match(tag, /type="button"/);
});

test("the box shows exactly one filled button, and it is Apply", () => {
  const tags = boxSlice(html).match(/<button\b[^>]*>/g) || [];
  assert.ok(tags.length >= 4, tags.join("\n"));
  const filled = tags.filter((t) => isFilled(classesOf(t)));
  assert.equal(filled.length, 1, filled.join("\n"));
  assert.match(filled[0], /id="catBulkApply"/);
});

test("Preview is still wired to build the plan", () => {
  assert.match(html, /bulkPrev\.addEventListener\('click', catBulkBuildPlan\)/);
});

test("a planted filled Preview is caught", () => {
  const planted = html.replace(
    'class="btn btn-sm btn-ghost" type="button" id="catBulkPreview"',
    'class="btn btn-sm" type="button" id="catBulkPreview"');
  assert.notEqual(planted, html);
  const filled = (boxSlice(planted).match(/<button\b[^>]*>/g) || []).filter((t) => isFilled(classesOf(t)));
  assert.equal(filled.length, 2);
});
