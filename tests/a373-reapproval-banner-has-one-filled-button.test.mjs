// a373 -- the job sheet's re-approval banner has one filled button.
//
// WHY. "One primary CTA per screen" (Phase 2, from the cycle 52 audit). The
// amber "Needs re-approval" banner on the job sheet drew "Copy the quote link
// again" and "Tell the customer why" side by side, both filled orange. The
// letter is the real next step: it says what changed and that the money paid
// is safe, and only a fresh approval clears the banner. Copying the link is
// secondary, and the filled "Copy link" just under the banner already does it.
// So Copy is now outlined, and Tell stays filled.
//
// An outlined button on the banner takes the banner's own ink (--warn border,
// --warn-fg text): the page's --line border is about 1.3:1 on --warn-bg in
// the light theme, so a plain ghost read as loose text. The contrast is
// measured here from the tokens in the file, light and dark.
// 11 Dec 2026, night shift cycle 53.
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
  assert.ok(m, `#${id} not found`);
  return m[0];
};

// The banner's static markup, from its opening div to its closing one.
function bannerSlice(src) {
  const a = src.indexOf('<div id="q_reapproval"');
  const b = src.indexOf('id="q_reapproval_tell"', a);
  assert.ok(a > 0 && b > a, "re-approval banner markup not found");
  return src.slice(a, src.indexOf("</div>", b) + 6).replace(/<!--[\s\S]*?-->/g, "");
}

function lum(hex) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("Tell the customer why is the filled primary button", () => {
  assert.ok(isFilled(classesOf(tagOf(html, "q_reapproval_tell"))));
});

test("Copy the quote link again is outlined, and keeps its id, key and size", () => {
  const tag = tagOf(html, "q_reapproval_resend");
  const cls = classesOf(tag);
  assert.ok(cls.includes("btn") && cls.includes("btn-sm") && cls.includes("btn-ghost"), tag);
  assert.match(tag, /data-t="reapprovalCopyLinkBtn"/);
});

test("the banner shows exactly one filled button", () => {
  const tags = bannerSlice(html).match(/<button\b[^>]*>/g) || [];
  assert.equal(tags.length, 2, tags.join("\n"));
  const filled = tags.filter((t) => isFilled(classesOf(t)));
  assert.equal(filled.length, 1, filled.join("\n"));
  assert.match(filled[0], /id="q_reapproval_tell"/);
});

test("the banner's outlined button takes the banner's tokens, no raw colours", () => {
  const m = html.match(/#q_reapproval \.btn-ghost\{([^}]*)\}/);
  assert.ok(m, "#q_reapproval .btn-ghost rule missing");
  assert.match(m[1], /border-color:var\(--warn\)/);
  assert.match(m[1], /color:var\(--warn-fg\)/);
  assert.doesNotMatch(m[1], /#[0-9a-f]{3,8}\b/i);
});

test("its label and outline are readable on the banner in light and dark", () => {
  const sets = [...html.matchAll(/--warn:(#[0-9A-Fa-f]{3,6});--warn-bg:(#[0-9A-Fa-f]{3,6});--warn-fg:(#[0-9A-Fa-f]{3,6})/g)];
  assert.ok(sets.length >= 2, "expected light and dark warn tokens");
  const paper = [...html.matchAll(/--paper:(#[0-9A-Fa-f]{3,6})/g)].map((x) => x[1]);
  assert.ok(paper.length >= 2, "expected light and dark --paper");
  sets.forEach(([, warn, bg, fg], i) => {
    assert.ok(ratio(fg, bg) >= 4.5, `label ${fg} on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
    assert.ok(ratio(warn, bg) >= 3, `outline ${warn} on ${bg}: ${ratio(warn, bg).toFixed(2)}`);
    // .btn-ghost:hover paints --paper behind the label.
    const p = paper[Math.min(i, paper.length - 1)];
    assert.ok(ratio(fg, p) >= 4.5, `hover label ${fg} on ${p}: ${ratio(fg, p).toFixed(2)}`);
  });
  // The reason for the rule: the plain ghost outline vanishes on light amber.
  const line = html.match(/--line:(#[0-9A-Fa-f]{3,6})/)[1];
  assert.ok(ratio(line, sets[0][2]) < 3, "plain --line is visible on --warn-bg after all; the rule may be unneeded");
});

test("a planted filled Copy button is caught", () => {
  const planted = html.replace(
    'class="btn btn-sm btn-ghost" id="q_reapproval_resend"',
    'class="btn btn-sm" id="q_reapproval_resend"');
  assert.notEqual(planted, html);
  const filled = (bannerSlice(planted).match(/<button\b[^>]*>/g) || []).filter((t) => isFilled(classesOf(t)));
  assert.equal(filled.length, 2);
});
